/*
端到端验证（不联网）：用假模型替换 agent-core 的模型，跑一遍真实的后端 + 全部模组。
确认：模组加载、工具调用、before-ask 注入、第一次连上发 snapshot、断线重连只补漏掉的事件、
设置保存写回文件并让「当前模型」生效、获取模型列表、网页构建带上模组。
*/

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'

const home = mkdtempSync(join(tmpdir(), 'agent-test-'))
const configPath = join(home, 'config.json')
writeFileSync(configPath, JSON.stringify({ core: { model: 'mock' } }))
process.env.AGENT_CONFIG = configPath

const prompts: string[] = []
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }
// 第一轮调用 now 工具，第二轮回答文字。
const model = new MockLanguageModelV4({
    modelId: 'mock',
    doStream: async options => {
        prompts.push(JSON.stringify(options.prompt))
        const first = prompts.length === 1
        const chunks: any[] = first
            ? [{ type: 'tool-call', toolCallId: 'c1', toolName: 'now', input: '{}' }]
            : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: '现在知道了' }, { type: 'text-end', id: 't' }]
        chunks.push({ type: 'finish', finishReason: { unified: first ? 'tool-calls' : 'stop', raw: undefined }, usage })
        return { stream: simulateReadableStream({ chunks }) }
    },
    doGenerate: async () => { throw new Error('只走流式') },
})

// 一个假的供应商：只回模型列表，用来测「获取模型列表」。
const upstream = Bun.serve({ port: 0, fetch: request => new URL(request.url).pathname === '/v1/models' && request.headers.get('authorization') === 'Bearer k'
    ? Response.json({ data: [{ id: 'b-model' }, { id: 'a-model' }] })
    : new Response('no', { status: 401 }) })

const { app } = await import('../backend/main.ts')
const { loadBackend, mods } = await import('../start.ts')
const base = () => `http://127.0.0.1:${app.http.server!.port}`

// 读一条推送连接：返回解析好的事件（snapshot 记成 { type: 'snapshot', ... }，每条带上 id），直到 until 满足。
async function listen(until: (events: any[]) => boolean, during?: () => unknown, last?: string) {
    const response = await fetch(`${base()}/api/events`, { headers: last ? { 'Last-Event-ID': last } : {} })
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
            const lines = Object.fromEntries(block.split('\n').map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]))
            if (!lines.data) continue
            const data = JSON.parse(lines.data)
            events.push({ ...(lines.event === 'snapshot' ? { type: 'snapshot', ...data } : data), id: lines.id })
            if (until(events)) break
        }
    }
    await reader.cancel()
    await pending
    return events
}

beforeAll(async () => {
    app.agent.config.model = model as any
    await loadBackend(app)
    app.serve(0)
})

afterAll(() => {
    app.http.stop(true)
    upstream.stop(true)
})

test('启动器找到全部模组，模组改了后端', () => {
    expect(mods().map(mod => mod.name)).toEqual(['clock', 'settings'])
    expect(app.tools.map(tool => tool.name)).toEqual(['now'])
})

test('模组新加的接口能访问', async () => {
    const { now } = await fetch(`${base()}/api/clock`).then(response => response.json())
    expect(Math.abs(now - Date.now())).toBeLessThan(5000)
})

test('一连上先收到 snapshot', async () => {
    const [first] = await listen(events => events.length > 0)
    expect(first).toMatchObject({ type: 'snapshot', history: [], running: false, draft: '', model: 'mock', config: { core: { model: 'mock' } } })
})

test('没有模型时不能发消息', async () => {
    const real = app.agent.config.model
    app.agent.config.model = 'unset'
    const send = await fetch(`${base()}/api/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'x' }) })
    app.agent.config.model = real
    expect(send.status).toBe(400)
    expect(app.agent.history).toEqual([])
})

test('发一条消息：工具调用、注入时间、回答都走通', async () => {
    const events = await listen(
        events => events.some(event => event.type === 'running' && !event.running),
        async () => expect((await fetch(`${base()}/api/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '几点了' }) })).status).toBe(202),
    )
    expect(prompts[0]).toContain('现在是 ')
    expect(events.some(event => event.type === 'tool-result' && event.result.toolName === 'now')).toBe(true)

    const [again] = await listen(events => events.length > 0)
    expect(again.type).toBe('snapshot')
    expect(again.history.map((message: any) => message.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    expect(again.history.at(-1).content.at(-1).text).toBe('现在知道了')
})

test('断线重连：带上最后的编号只补发漏掉的事件，不发 snapshot', async () => {
    const [snapshot] = await listen(events => events.length > 0)
    // 断开期间发生了两件事
    app.configure({ ...app.config, clock: { format: 'HH:mm' } })
    app.configure({ ...app.config, clock: { format: 'HH:mm:ss' } })
    const missed = await listen(events => events.length >= 2, undefined, snapshot.id)
    expect(missed.map(event => event.type)).toEqual(['config', 'config'])
    expect(missed.map(event => event.config.clock.format)).toEqual(['HH:mm', 'HH:mm:ss'])
})

test('后端重启过（编号来自上一次启动）：改发 snapshot', async () => {
    const [first] = await listen(events => events.length > 0, undefined, 'oldstart:5')
    expect(first.type).toBe('snapshot')
})

test('获取模型列表：后端替网页去问供应商', async () => {
    const ask = (apiKey: string) => fetch(`${base()}/api/settings/models`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseURL: `http://127.0.0.1:${upstream.port}/v1`, apiKey, protocol: 'chat' }),
    })
    expect(await (await ask('k')).json()).toEqual({ models: ['a-model', 'b-model'] })
    expect((await ask('wrong')).status).toBe(502)
})

test('保存设置：写回 config.json，推送新配置，「当前模型」覆盖 agent-core 的连接', async () => {
    const next = {
        core: { system: '新提示词' },
        settings: {
            model: 'up/a-model',
            providers: [{ template: 'openai', name: 'up', baseURL: 'http://up/v1', apiKey: 'k', protocol: 'chat', models: [{ template: 'model', id: 'a-model', context: 64000 }] }],
        },
    }
    const events = await listen(
        events => events.some(event => event.type === 'config'),
        () => fetch(`${base()}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }),
    )
    const pushed = events.find(event => event.type === 'config')
    expect(pushed.config).toEqual(next)
    expect(pushed.model).toBe('a-model')
    expect(JSON.parse(readFileSync(configPath, 'utf8'))).toEqual(next)
    expect(app.agent.config).toMatchObject({ system: '新提示词', model: 'a-model', baseURL: 'http://up/v1', apiKey: 'k', maxContextTokens: 64000, loop: { idleRounds: 1 } })
})

test('前端构建把模组打进网页', async () => {
    const { build } = await import('vite')
    const { viteConfig } = await import('../start.ts')
    const outDir = join(home, 'dist')
    await build({ ...await viteConfig(), logLevel: 'error', build: { outDir, emptyOutDir: true } })
    const assets = join(outDir, 'assets')
    const code = readdirSync(assets).filter(name => name.endsWith('.js')).map(name => readFileSync(join(assets, name), 'utf8')).join('\n')
    for (const text of ['服务器时间', '/api/clock', '获取模型列表', '顶栏显示格式']) expect(code.includes(text)).toBe(true)
}, 60000)
