/*
端到端验证（不联网）：用假模型替换 agent-core 的模型，跑一遍真实的后端 + 时钟模组。
确认：模组加载顺序和改动、工具被模型调用、before-ask 注入、HTTP 接口、推送、网页构建带上模组。
*/

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'

const home = mkdtempSync(join(tmpdir(), 'agent-test-'))
writeFileSync(join(home, 'config.json'), JSON.stringify({ model: 'mock' }))
process.env.AGENT_CONFIG = join(home, 'config.json')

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

const { app } = await import('../backend/main.ts')
const { loadBackend, mods } = await import('../start.ts')
let server: ReturnType<typeof app.serve>
const base = () => `http://127.0.0.1:${server.port}`

beforeAll(async () => {
    app.agent.config.model = model as any
    await loadBackend(app)
    server = app.serve(0)
})

afterAll(() => server.stop(true))

test('启动器找到时钟模组，模组改了后端', () => {
    expect(mods().map(mod => mod.name)).toEqual(['clock'])
    expect(app.tools.map(tool => tool.name)).toEqual(['now'])
    expect(app.routes.has('GET /api/clock')).toBe(true)
})

test('模组新加的接口能访问', async () => {
    const { now } = await fetch(`${base()}/api/clock`).then(response => response.json())
    expect(Math.abs(now - Date.now())).toBeLessThan(5000)
})

test('发一条消息：推送、工具调用、注入时间、回答都走通', async () => {
    const events: any[] = []
    const stream = await fetch(`${base()}/api/events`)
    const reader = stream.body!.getReader()
    const decoder = new TextDecoder()
    const reading = (async () => {
        let buffer = ''
        while (true) {
            const { value, done } = await reader.read()
            if (done) return
            buffer += decoder.decode(value)
            for (const block of buffer.split('\n\n').slice(0, -1)) {
                if (block.startsWith('data: ')) events.push(JSON.parse(block.slice(6)))
            }
            buffer = buffer.split('\n\n').at(-1)!
            if (events.some(event => event.type === 'running' && !event.running)) return
        }
    })()

    const sent = await fetch(`${base()}/api/send`, { method: 'POST', body: JSON.stringify({ text: '几点了' }) })
    expect(sent.status).toBe(202)
    await reading
    await reader.cancel()

    expect(prompts[0]).toContain('现在是 ')
    expect(events.some(event => event.type === 'tool-result' && event.result.toolName === 'now')).toBe(true)
    const { history, running } = await fetch(`${base()}/api/history`).then(response => response.json())
    expect(running).toBe(false)
    expect(history.map((message: any) => message.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    expect(history.at(-1).content.at(-1).text).toBe('现在知道了')
})

test('前端构建把时钟模组打进网页', async () => {
    const { build } = await import('vite')
    const { viteConfig } = await import('../start.ts')
    const outDir = join(home, 'dist')
    await build({ ...await viteConfig(), logLevel: 'error', build: { outDir, emptyOutDir: true } })
    const assets = join(outDir, 'assets')
    const code = readdirSync(assets).filter(name => name.endsWith('.js')).map(name => readFileSync(join(assets, name), 'utf8')).join('\n')
    expect(code.includes('服务器时间')).toBe(true)
    expect(code.includes('/api/clock')).toBe(true)
}, 60000)
