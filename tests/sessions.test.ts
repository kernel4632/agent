/*
会话模组的端到端验证（不联网）：假模型跑真实的后端 + 存盘文件。
确认：新建会话并切换、发消息后 history 真写进文件、标题取第一条用户消息前 30 字、
切换会话后 snapshot 返回对方的 history、列表按 updatedAt 倒序且不含 history、
改名 / 置顶 / 隐藏生效、「直到回复」的隐藏有 answer 后恢复、删除当前会话自动切走（没有就新建）。

和 approve.test.ts / start.test.ts 共用同一个进程与模块缓存（bun test 如此），三个文件用的是同一个
app 单例：backend/config.ts 只在首次 import 时读一次 AGENT_CONFIG，配置路径被最先跑的 approve 定下。
本文件按字母序排在 start 前面：自己起服务跑完，afterAll 把服务停掉、agent 置空、还原 options 包装，
交给 start.test.ts 继续。sessions 模组的存盘目录在配置文件同级的 sessions/ 下。
*/

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'
import { list } from '../mods/session-list/frontend/list'
import { groupSessions } from '../mods/session-groups/frontend/groups'

const home = mkdtempSync(join(tmpdir(), 'agent-sessions-test-'))
const configPath = join(home, 'config.json')
writeFileSync(
    configPath,
    JSON.stringify({ core: { loop: { idleRounds: 1 } }, server: { port: 0, devPort: 0 }, disabled: [] }),
)
process.env.AGENT_CONFIG = configPath

const { app } = await import('../backend/app.ts')
const { loadBackend } = await import('../load/mods.ts')
// 真正生效的配置文件路径：backend/config.ts 只在首次 import 时读一次 AGENT_CONFIG，
// 和 approve.test.ts 一起跑时路径被它定下；存盘目录在它的同级 sessions/ 下。
const { path: activeConfig } = await import('../backend/config')
const dir = join(dirname(activeConfig), 'sessions')
const base = () => `http://127.0.0.1:${app.http.server!.port}`
const json = (method: string, body: unknown) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
})

const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
}
// 假模型：每句都回「你好」（纯文字，不触发工具审批）。
const mock = new MockLanguageModelV4({
    modelId: 'mock',
    doStream: async () => ({
        stream: simulateReadableStream({
            chunks: [
                { type: 'text-start', id: 't' },
                { type: 'text-delta', id: 't', delta: '你好' },
                { type: 'text-end', id: 't' },
                { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
            ],
        }),
    }),
    doGenerate: async () => {
        throw new Error('只走流式')
    },
})

// 读一份存盘的会话。
const stored = (id: string) => JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))

// 清空存盘目录：要断言全局列表状态的测试先清场。
function clean() {
    for (const name of readdirSync(dir)) if (name.endsWith('.json')) unlinkSync(join(dir, name))
}

// 等一个条件成立（send 是异步的，结果从推送里来）。
async function waitFor(check: () => boolean) {
    for (let i = 0; i < 250; i++) {
        if (check()) return
        await Bun.sleep(20)
    }
    throw new Error('超时')
}

// 新建会话并切换，返回 id。
async function create() {
    const { id } = await fetch(`${base()}/api/sessions`, { method: 'POST' }).then(response => response.json())
    return id as string
}

// 发一条消息并等它写盘（history 至少 user + assistant 两条）。
async function send(id: string, text: string) {
    await fetch(`${base()}/api/send`, json('POST', { text }))
    await waitFor(() => stored(id).history.length >= 2)
}

// 读一条推送连接：返回解析好的事件（snapshot 记成 { type: 'snapshot', ... }），直到 until 满足。
// 注意：事件的 id 字段是数据里的（sessions:switch 的 id 是会话 id），帧编号记在 fid 里。
async function listen(until: (events: any[]) => boolean, during?: () => unknown) {
    const response = await fetch(`${base()}/api/events`)
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    const events: any[] = []
    let buffer = ''
    const pending = during?.()
    while (!until(events)) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value)
        const blocks = buffer.split('\n\n')
        buffer = blocks.pop()!
        for (const block of blocks) {
            const lines = Object.fromEntries(
                block
                    .split('\n')
                    .map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]),
            )
            if (!lines.data) continue
            const data = JSON.parse(lines.data)
            events.push({ ...(lines.event === 'snapshot' ? { type: 'snapshot', ...data } : data), fid: lines.id })
            if (until(events)) break
        }
    }
    await reader.cancel()
    await pending
    return events
}

let restoreOptions: (() => void) | undefined

beforeAll(async () => {
    await loadBackend(app) // 幂等：模组后端已加载过就直接跳过
    // 强制用假模型：不管配置里选了什么模型都换成它。afterAll 里还原，别污染 start.test.ts 的包装链。
    const options = app.options
    app.options = config => ({ ...options(config), model: mock })
    restoreOptions = () => {
        app.options = options
    }
    app.serve() // serve 里先 apply：配置没选模型，包装器注入假模型
})

afterAll(() => {
    restoreOptions?.()
    app.http.server?.stop(true) // 直接停掉本文件起的服务，交给 start.test.ts 再起
    app.agent = null // 把干净状态交给 start.test.ts
})

test('新建会话并切换：文件建好，app.agent 指向它', async () => {
    clean()
    const id = await create()
    expect(existsSync(join(dir, `${id}.json`))).toBe(true)
    expect(app.agent?.id).toBe(id)
    expect(stored(id)).toMatchObject({ id, title: '', pinned: false, hidden: null, history: [] })
})

test('普通列表保留旧置顶数据与顺序，分组只改变展示，关闭后没有组名和图标', () => {
    const date = (day: number) => new Date(2026, 5, day).getTime()
    const items = [10, 9, 4, 3, 2].map(day => ({
        id: String(day),
        title: '',
        createdAt: date(day),
        updatedAt: date(day),
        pinned: day === 2,
        hidden: null,
    }))
    const groups = groupSessions(items, date(10))
    expect(groups.map(group => group.label)).toEqual(['置顶', '今天', '昨天', '七天内', '更早'])
    expect(groups.flatMap(group => group.items.map(item => item.id))).toEqual(['2', '10', '9', '4', '3'])
    expect(list.sections(items)).toEqual([{ items }])
    expect(items[4].pinned).toBe(true)
    expect(list.sections([])).toEqual([])
    expect(groupSessions([])).toEqual([])
})

test('发消息：history 写回文件，标题取第一条用户消息前 30 字', async () => {
    clean()
    const id = await create()
    await send(id, '你好呀')
    const session = stored(id)
    expect(session.history.map((message: any) => message.role)).toEqual(['user', 'assistant'])
    expect(session.title).toBe('你好呀')
})

test('切换会话：use 推 sessions:switch，snapshot 返回对方的 history', async () => {
    clean()
    const a = await create()
    await send(a, '会话一的话')
    const b = await create()
    await send(b, '会话二的话')
    // 切回 a：推送里有 sessions:switch，带上对方的 history。
    const events = await listen(
        events => events.some(event => event.type === 'sessions:switch'),
        () => fetch(`${base()}/api/sessions/${a}/use`, { method: 'POST' }),
    )
    const switched = events.find(event => event.type === 'sessions:switch')
    expect(switched.id).toBe(a)
    expect(switched.ready).toBe(true)
    expect(switched.run).toBeNull()
    expect(switched.history.map((message: any) => message.role)).toEqual(['user', 'assistant'])
    expect(JSON.stringify(switched.history)).toContain('会话一的话')
    expect(app.agent?.id).toBe(a)
    // 第一次连上收 snapshot：history 也是当前会话（a）的。
    const [snapshot] = await listen(events => events.length > 0)
    expect(JSON.stringify(snapshot.history)).toContain('会话一的话')
})

test('列表：按 updatedAt 倒序，不含 history，带当前会话', async () => {
    clean()
    const a = await create()
    const b = await create()
    await Bun.sleep(5)
    await fetch(`${base()}/api/sessions/${a}`, json('PATCH', { title: 'a 排前面' }))
    const data = await fetch(`${base()}/api/sessions`).then(response => response.json())
    expect(data.sessions.map((item: any) => item.id)).toEqual([a, b])
    expect(data.sessions[0]).not.toHaveProperty('history')
    expect(data.sessions[0]).toMatchObject({ title: 'a 排前面' })
    expect(data.current).toBe(b)
})

test('改名 / 置顶 / 隐藏：PATCH 生效，「直到回复」的隐藏有 answer 后恢复', async () => {
    clean()
    const id = await create()
    await fetch(`${base()}/api/sessions/${id}`, json('PATCH', { title: '新名字', pinned: true }))
    let data = await fetch(`${base()}/api/sessions`).then(response => response.json())
    expect(data.sessions.find((item: any) => item.id === id)).toMatchObject({ title: '新名字', pinned: true })
    await fetch(`${base()}/api/sessions/${id}`, json('PATCH', { hidden: 'reply' }))
    data = await fetch(`${base()}/api/sessions`).then(response => response.json())
    expect(data.sessions.find((item: any) => item.id === id).hidden).toBe('reply')
    // 有 answer 后恢复显示。
    await send(id, '再聊一句')
    data = await fetch(`${base()}/api/sessions`).then(response => response.json())
    expect(data.sessions.find((item: any) => item.id === id).hidden).toBeNull()
})

test('删除当前会话：自动切到最新的一个；删完没有就新建', async () => {
    clean()
    const a = await create()
    const b = await create() // 当前是 b
    await send(b, 'b 的话') // b 的 updatedAt 最新
    const removed = await fetch(`${base()}/api/sessions/${b}`, { method: 'DELETE' }).then(response => response.json())
    expect(removed.id).toBe(a)
    expect(app.agent?.id).toBe(a)
    expect(existsSync(join(dir, `${b}.json`))).toBe(false)
    // 把最后一个也删了：自动新建一个并切过去。
    const gone = await fetch(`${base()}/api/sessions/${a}`, { method: 'DELETE' }).then(response => response.json())
    expect(gone.id).toBeTruthy()
    expect(gone.id).not.toBe(a)
    expect(app.agent?.id).toBe(gone.id)
})
