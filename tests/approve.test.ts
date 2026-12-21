/*
工具审批的端到端验证（不联网）：假模型发一个 now 工具调用 → approve:request 带着参数到达网页 →
POST /api/approve 允许 → 工具真跑了（tool-run）、answer 到了；
拒绝 → 工具没跑（没有 tool-run），结果是 execution-denied，拒绝原因进了下一轮提示词。

和其他测试文件共用同一个进程与模块缓存（bun test 如此），用的是同一个 app 单例：
- backend/config.ts 只在首次 import 时读一次 AGENT_CONFIG。这里顶层故意不 import 后端，
  把定路径的机会让给别人（合并跑时是 sessions.test 拉起来的 start.test）；单独跑本文件时，
  这里的 beforeAll 第一个 import，路径就定在本文件的临时 config 上。
- afterAll 把这次起的服务直接停掉、假模型开关关掉、agent 置空，交给后面的文件。
*/

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'

const home = mkdtempSync(join(tmpdir(), 'agent-approve-test-'))
const configPath = join(home, 'config.json')
writeFileSync(
    configPath,
    JSON.stringify({ core: { loop: { idleRounds: 1 } }, server: { port: 0, devPort: 0 }, disabled: [] }),
)
process.env.AGENT_CONFIG = configPath

// app 在 beforeAll 里才 import（顶层 import 会抢先把 config 路径定在这里）。
let app: (typeof import('../backend/app.ts'))['app']
const base = () => `http://127.0.0.1:${app.http.server!.port}`
const json = (method: string, body: unknown) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
})

const prompts: string[] = []
const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
}
// 每次 send 两轮：第一轮调 now 工具（带参数，验证 approve:request 的参数预览），第二轮用文字回答。
// firstRound 由每个测试在发送前重置。
let firstRound = true
const mock = new MockLanguageModelV4({
    modelId: 'mock',
    doStream: async options => {
        prompts.push(JSON.stringify(options.prompt))
        const chunks: any[] = firstRound
            ? [{ type: 'tool-call', toolCallId: 'c1', toolName: 'now', input: '{"city":"hangzhou"}' }]
            : [
                  { type: 'text-start', id: 't' },
                  { type: 'text-delta', id: 't', delta: '查过了' },
                  { type: 'text-end', id: 't' },
              ]
        chunks.push({
            type: 'finish',
            finishReason: { unified: firstRound ? 'tool-calls' : 'stop', raw: undefined },
            usage,
        })
        firstRound = false
        return { stream: simulateReadableStream({ chunks }) }
    },
    doGenerate: async () => {
        throw new Error('只走流式')
    },
})

// 测试开关：打开后，配置里没选模型时用假模型（和模组一样包住 app.options）。
let useMock = false

// 读一条推送连接：返回解析好的事件（snapshot 记成 { type: 'snapshot', ... }，每条带上 id），直到 until 满足。
async function listen(until: (events: any[]) => boolean, during?: () => unknown, last?: string) {
    const response = await fetch(`${base()}/api/events`, {
        headers: last ? { 'Last-Event-ID': last } : undefined,
    })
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
            events.push({ ...(lines.event === 'snapshot' ? { type: 'snapshot', ...data } : data), id: lines.id })
            if (until(events)) break
        }
    }
    await reader.cancel()
    await pending
    return events
}

// 发一条消息，等它被审批拦住（approve:request 到达），返回收到的事件和这条审批的 toolCallId。
async function sendUntilApproval(text: string) {
    const first = await listen(
        events => events.some(event => event.type === 'approve:request'),
        () => fetch(`${base()}/api/send`, json('POST', { text })),
    )
    return { first, toolCallId: first.find(event => event.type === 'approve:request').toolCallId }
}

// 决定一条审批，等这次 send 结束（answer）。
// 带编号重连时，后端攒到第一条新事件才回响应头：先把 listen 挂上（不 await），再 POST 决定，事件就流过来了。
async function decide(toolCallId: string, body: Record<string, unknown>) {
    const rest = listen(events => events.some(event => event.type === 'answer'), undefined, lastId)
    await fetch(`${base()}/api/approve`, json('POST', { toolCallId, ...body }))
    return rest
}

let lastId = ''

beforeAll(async () => {
    ;({ app } = await import('../backend/app.ts'))
    const { loadBackend } = await import('../load/mods.ts')
    await loadBackend(app)
    const options = app.options
    app.options = config => {
        const result = options(config)
        return useMock && !result.model ? { ...result, model: mock } : result
    }
    useMock = true
    app.serve() // serve 里先 apply：配置没选模型，包装器注入假模型，agent 创建
})

afterAll(() => {
    app.http.server?.stop(true) // 直接停掉本文件起的服务（Elysia 再来一轮 listen / stop 会出错）
    useMock = false // 关掉本文件的假模型注入，让后面的测试文件顶上
    app.agent = null // 把干净状态交给后面的文件
    app.run = null
    app.stream.tail = []
})

test('允许：approve:request 带着工具参数到达，允许后工具真跑了，answer 到了', async () => {
    firstRound = true
    const { first, toolCallId } = await sendUntilApproval('几点了')
    const request = first.find(event => event.type === 'approve:request')
    expect(request).toMatchObject({ toolName: 'now', input: { city: 'hangzhou' } })

    lastId = first.at(-1).id
    const events = [...first, ...(await decide(toolCallId, { allow: true }))]
    expect(events.find(event => event.type === 'approve:resolved')).toMatchObject({ toolCallId, allow: true })
    expect(events.some(event => event.type === 'tool-run')).toBe(true) // 工具真跑了
    expect(events.at(-1).answer).toMatchObject({ text: '查过了', steps: 2 })
})

test('拒绝：工具没跑，结果是 execution-denied，原因进了下一轮提示词', async () => {
    firstRound = true
    const { first, toolCallId } = await sendUntilApproval('还是几点了')

    lastId = first.at(-1).id
    const events = [...first, ...(await decide(toolCallId, { allow: false, reason: '不想让你查' }))]
    expect(events.find(event => event.type === 'approve:resolved')).toMatchObject({ toolCallId, allow: false })
    expect(events.some(event => event.type === 'tool-run')).toBe(false) // 工具真没跑
    expect(events.find(event => event.type === 'tool-result').result.output).toMatchObject({
        type: 'execution-denied',
        reason: '不想让你查',
    })
    expect(prompts.at(-1)).toContain('不想让你查') // 拒绝原因进了下一轮提示词
    expect(events.at(-1).answer.text).toBe('查过了')
})
