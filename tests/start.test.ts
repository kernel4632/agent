/*
端到端验证（不联网）：用假模型跑一遍真实的后端 + 全部模组。假模型和模组走同一个口子：包住 app.options。
确认：没模型时不创建 agent、模组加载（bridge / clock / settings）、agent-core 事件原样推给网页、
send 的开始和结束带上 agent-core 原样的返回值、before-ask 注入、第一次连上发 snapshot、
回复到一半刷新能从 tail 重放出草稿、断线重连只补漏掉的事件、
设置模组保存写回文件并推 settings:config、「当前模型」生效、获取模型列表、
bridge 起子进程走 JSON 行通信、网页构建带上模组前端和 settings.push。
*/

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'

const home = mkdtempSync(join(tmpdir(), 'agent-test-'))
const configPath = join(home, 'config.json')
writeFileSync(
    configPath,
    JSON.stringify({ core: { loop: { idleRounds: 1 } }, server: { port: 0, devPort: 0 }, disabled: [] }),
)
process.env.AGENT_CONFIG = configPath

const prompts: string[] = []
const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
}
// 设了 hold 时，假模型写出「一半」后停住，等 hold 被兑现才写完（用来测回复到一半刷新）。
let hold: Promise<void> | null = null
// 第一轮调用 now 工具，之后回答文字。
const mock = new MockLanguageModelV4({
    modelId: 'mock',
    doStream: async options => {
        prompts.push(JSON.stringify(options.prompt))
        const first = prompts.length === 1
        if (hold) {
            const wait = hold
            return {
                stream: new ReadableStream({
                    start(controller) {
                        controller.enqueue({ type: 'text-start', id: 't' })
                        controller.enqueue({ type: 'text-delta', id: 't', delta: '一半' })
                        // 被停止时流已经关了，就不再往里写。
                        void wait.then(() => {
                            if (options.abortSignal?.aborted) return
                            controller.enqueue({ type: 'text-end', id: 't' })
                            controller.enqueue({
                                type: 'finish',
                                finishReason: { unified: 'stop', raw: undefined },
                                usage,
                            })
                            controller.close()
                        })
                    },
                }),
            }
        }
        const chunks: any[] = first
            ? [{ type: 'tool-call', toolCallId: 'c1', toolName: 'now', input: '{}' }]
            : [
                  { type: 'text-start', id: 't' },
                  { type: 'text-delta', id: 't', delta: '现在' },
                  { type: 'text-delta', id: 't', delta: '知道了' },
                  { type: 'text-end', id: 't' },
              ]
        chunks.push({ type: 'finish', finishReason: { unified: first ? 'tool-calls' : 'stop', raw: undefined }, usage })
        return { stream: simulateReadableStream({ chunks }) }
    },
    doGenerate: async () => {
        throw new Error('只走流式')
    },
})

// 一个假的供应商：只回模型列表，用来测「获取模型列表」。
const upstream = Bun.serve({
    port: 0,
    fetch: request =>
        new URL(request.url).pathname === '/v1/models' && request.headers.get('authorization') === 'Bearer k'
            ? Response.json({ data: [{ id: 'b-model' }, { id: 'a-model' }] })
            : new Response('no', { status: 401 }),
})

const { app } = await import('../backend/app.ts')
const { loadBackend, mods, root } = await import('../load/mods.ts')
const { viteConfig } = await import('../load/web.ts')
const base = () => `http://127.0.0.1:${app.http.server!.port}`
const json = (method: string, body: unknown) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
})

// 测试开关：打开后，配置里没选模型时用假模型（和模组一样包住 app.options）。
let useMock = false
const options = app.options
app.options = config => {
    const result = options(config)
    return useMock && !result.model ? { ...result, model: mock } : result
}

// 读一条推送连接：返回解析好的事件（snapshot 记成 { type: 'snapshot', ... }，每条带上 id），直到 until 满足。
async function listen(until: (events: any[]) => boolean, during?: () => unknown, last?: string) {
    const response = await fetch(`${base()}/api/events${last ? `?last=${encodeURIComponent(last)}` : ''}`)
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

beforeAll(async () => {
    await loadBackend(app)
    app.serve()
})

afterAll(() => {
    app.http.stop(true)
    upstream.stop(true)
})

test('加载器找到全部模组，模组改了后端', () => {
    expect(mods().map(mod => mod.name)).toEqual(['bridge', 'clock', 'settings'])
    expect(app.tools.map(tool => tool.name)).toEqual(['now'])
})

test('bridge：起一个子进程走 JSON 行通信，成功拿返回值，失败被拒绝', async () => {
    // 子进程是 tests/fixtures/bridge-worker.ts：每行读 stdin 的 { id, name, args }，算完往 stdout 写一行。
    const { spawn } = await import('../mods/bridge/backend.ts')
    const { call, kill } = spawn(['bun', 'fixtures/bridge-worker.ts'], import.meta.dir)
    expect(await call('double', { n: 21 })).toBe(42)
    // 第二条用 .catch 接再 await：直接写 await expect(call(...)).rejects 会挂（实测 Bun 1.4.5 + Windows，
    // 第二条调用必挂：父进程读不到子进程 stdout 的第二条回应，promise 永远不 settle；原因没查清）。
    const failure = call('fail', {}).catch((error: Error) => error.message)
    expect(await failure).toBe('故意失败')
    kill()
})

test('没有模型：不创建 agent，snapshot 里 ready 为 false；硬发消息得到原样的错误', async () => {
    expect(app.agent).toBeNull()
    const [first] = await listen(events => events.length > 0)
    expect(first).toMatchObject({ type: 'snapshot', history: [], ready: false, run: null, tail: [] })
    const events = await listen(
        events => events.some(event => event.type === 'error'),
        () => fetch(`${base()}/api/send`, json('POST', { text: 'x' })),
    )
    expect(events.find(event => event.type === 'error').error.message).toContain('还没有选择模型')
    expect(app.agent).toBeNull()
})

test('有了模型才创建 agent，推一条 ready', async () => {
    useMock = true
    const events = await listen(
        events => events.some(event => event.type === 'ready'),
        () => app.apply(app.config),
    )
    expect(events.at(-1).type).toBe('ready')
    expect(app.agent).not.toBeNull()
})

test('模组新加的接口能访问', async () => {
    const { now } = await fetch(`${base()}/api/clock`).then(response => response.json())
    expect(Math.abs(now - Date.now())).toBeLessThan(5000)
})

test('发一条消息：agent-core 的事件原样到达，结束带上它原样的返回值', async () => {
    const events = await listen(
        events => events.some(event => event.type === 'answer'),
        async () => expect((await fetch(`${base()}/api/send`, json('POST', { text: '几点了' }))).status).toBe(202),
    )
    const types = events.map(event => event.type)
    expect(types[1]).toBe('send')
    for (const type of [
        'before-ask',
        'request-start',
        'tool-call',
        'tool-result',
        'text-delta',
        'request-end',
        'message',
        'step',
    ])
        expect(types).toContain(type)
    expect(events.filter(event => event.type === 'text-delta').map(event => event.text)).toEqual(['现在', '知道了'])
    const answer = events.find(event => event.type === 'answer')
    expect(answer.run).toBe(events[1].run)
    expect(answer.answer).toMatchObject({ text: '现在知道了', steps: 2 })
    expect(prompts[0]).toContain('现在是 ')

    const [again] = await listen(events => events.length > 0)
    expect(again).toMatchObject({ type: 'snapshot', ready: true, run: null, tail: [] })
    expect(again.history.map((message: any) => message.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
})

test('回复到一半刷新：snapshot 带上正在跑的编号和 tail，重放 tail 就是写到一半的回复', async () => {
    let release = () => {}
    hold = new Promise(resolve => {
        release = resolve
    })
    await listen(
        events => events.some(event => event.type === 'text-delta'),
        () => fetch(`${base()}/api/send`, json('POST', { text: '慢慢说' })),
    )
    const [snapshot] = await listen(events => events.length > 0)
    expect(snapshot.run).not.toBeNull()
    expect(
        snapshot.tail
            .filter((event: any) => event.type === 'text-delta')
            .map((event: any) => event.text)
            .join(''),
    ).toBe('一半')
    expect(snapshot.history.at(-1)).toMatchObject({ role: 'user' })
    // 带编号重连时，没有新事件前后端不回响应头，所以先连上再放行。
    const rest = listen(events => events.some(event => event.type === 'answer'), undefined, snapshot.id)
    hold = null
    release()
    expect((await rest).at(-1).answer.text).toBe('一半')
})

test('停止：agent-core 原样的错误（kind: aborted）作为 error 推给网页', async () => {
    let release = () => {}
    hold = new Promise(resolve => {
        release = resolve
    })
    const events = await listen(
        events => events.some(event => event.type === 'error'),
        async () => {
            await fetch(`${base()}/api/send`, json('POST', { text: '停下' }))
            await Bun.sleep(50)
            expect(await (await fetch(`${base()}/api/stop`, { method: 'POST' })).json()).toMatchObject({
                stopped: true,
                wasRunning: true,
            })
        },
    )
    hold = null
    release()
    expect(events.find(event => event.type === 'error').error.kind).toBe('aborted')
})

test('断线重连：带上最后的编号只补发漏掉的事件，不发 snapshot', async () => {
    const [snapshot] = await listen(events => events.length > 0)
    // 断开期间设置模组推了两次配置
    await fetch(`${base()}/api/settings`, json('PUT', { ...app.config, clock: { format: 'HH:mm' } }))
    await fetch(`${base()}/api/settings`, json('PUT', { ...app.config, clock: { format: 'HH:mm:ss' } }))
    const missed = await listen(events => events.length >= 2, undefined, snapshot.id)
    expect(missed.map(event => event.type)).toEqual(['settings:config', 'settings:config'])
    expect(missed.map(event => event.config.clock.format)).toEqual(['HH:mm', 'HH:mm:ss'])
})

test('后端重启过（编号来自上一次启动）：改发 snapshot', async () => {
    const [first] = await listen(events => events.length > 0, undefined, 'oldstart:5')
    expect(first.type).toBe('snapshot')
})

test('网页路由：还没构建时说明原因，不能读到 dist 外面的文件', async () => {
    const page = await fetch(`${base()}/`)
    expect([200, 404]).toContain(page.status)
    const escape = await fetch(`${base()}/..%2F..%2Fpackage.json`)
    expect(await escape.text()).not.toContain('"workspaces"')
})

test('获取模型列表：后端替网页去问供应商；没填地址被拒', async () => {
    const ask = (apiKey: string) =>
        fetch(
            `${base()}/api/settings/models`,
            json('POST', { baseURL: `http://127.0.0.1:${upstream.port}/v1`, apiKey, protocol: 'chat' }),
        )
    expect(await (await ask('k')).json()).toEqual({ models: ['a-model', 'b-model'] })
    expect((await ask('wrong')).status).toBe(502)
    expect((await fetch(`${base()}/api/settings/models`, json('POST', { baseURL: '' }))).status).toBe(422)
})

test('保存设置：设置模组写回 config.json，推 settings:config，「当前模型」覆盖 agent-core 的连接，历史留着', async () => {
    const history = app.agent!.history.length
    const next = {
        ...app.config,
        core: { system: '新提示词', loop: { idleRounds: 1 } },
        settings: {
            model: 'up/a-model',
            providers: [
                {
                    template: 'openai',
                    name: 'up',
                    baseURL: 'http://up/v1',
                    apiKey: 'k',
                    protocol: 'chat',
                    models: [{ template: 'model', id: 'a-model', context: 64000 }],
                },
            ],
        },
    }
    const events = await listen(
        events => events.some(event => event.type === 'settings:config'),
        () => fetch(`${base()}/api/settings`, json('PUT', next)),
    )
    expect(events.find(event => event.type === 'settings:config').config).toEqual(next)
    expect(JSON.parse(readFileSync(configPath, 'utf8'))).toEqual(next)
    expect(app.agent!.config).toMatchObject({
        system: '新提示词',
        model: 'a-model',
        baseURL: 'http://up/v1',
        apiKey: 'k',
        maxContextTokens: 64000,
        loop: { idleRounds: 1 },
    })
    expect(app.agent!.history.length).toBe(history)
})

test('前端构建：模组的前端和 settings.push 都打进网页，关掉的模组不进', async () => {
    const build = async (disabled: string[]) => {
        writeFileSync(configPath, JSON.stringify({ ...app.config, disabled }))
        const { build } = await import('vite')
        const outDir = join(home, `dist-${disabled.length}`)
        await build({ ...(await viteConfig()), logLevel: 'error', build: { outDir, emptyOutDir: true } })
        const assets = join(outDir, 'assets')
        return readdirSync(assets)
            .filter(name => name.endsWith('.js'))
            .map(name => readFileSync(join(assets, name), 'utf8'))
            .join('\n')
    }
    const all = await build([])
    // 模组前端的字符串 + settings.push 填进去的模组名（加载器生成的 /@mods 脚本进了产物）。
    for (const text of [
        '服务器时间',
        '/api/clock',
        '获取模型列表',
        '顶栏显示格式',
        'name:"clock"',
        'name:"settings"',
    ]) {
        expect(all.includes(text)).toBe(true)
    }
    const withoutClock = await build(['clock'])
    expect(withoutClock.includes('顶栏显示格式')).toBe(false)
    expect(withoutClock.includes('name:"clock"')).toBe(false)
    expect(withoutClock.includes('获取模型列表')).toBe(true)
}, 60000)

test('run 一次性 CLI：流式打印答案、返回 0，出错返回 1', async () => {
    const { runOnce } = await import('../cli/run')
    // 抓 stdout / stderr。
    const collect = (stream: 'stdout' | 'stderr') => {
        const chunks: string[] = []
        const target = process[stream]
        const original = target.write.bind(target)
        target.write = ((chunk: unknown) => {
            chunks.push(String(chunk))
            return true
        }) as any
        return {
            text: () => chunks.join(''),
            restore: () => {
                target.write = original
            },
        }
    }

    // 正常：重置配置去掉「当前模型」，让测试的假模型顶上；answer 回来返回 0，文字进了 stdout。
    useMock = true
    app.config = { core: { loop: { idleRounds: 1 } }, server: app.config.server, disabled: [] }
    app.apply(app.config)
    const out = collect('stdout')
    const err = collect('stderr')
    const ok = await runOnce('测试一下', base())
    out.restore()
    err.restore()
    expect(ok).toBe(0)
    expect(out.text()).toContain('现在知道了')

    // 出错：没有模型时硬发，agent.send 抛错，error 事件进 stderr，返回 1。
    app.agent = null
    const out2 = collect('stdout')
    const err2 = collect('stderr')
    const bad = await runOnce('测试报错', base())
    out2.restore()
    err2.restore()
    expect(bad).toBe(1)
    expect(err2.text()).toContain('还没有选择模型')
}, 30000)

test('鼠标解析：滚轮上下、左键点击、跨 chunk 的半截序列', async () => {
    const { parse } = await import('../cli/tui/mouse')
    expect(parse('\x1b[<64;10;5M')).toEqual({ events: [{ kind: 'wheel-up', col: 10, row: 5 }], rest: '' })
    expect(parse('\x1b[<65;3;7m').events).toEqual([{ kind: 'wheel-down', col: 3, row: 7 }])
    expect(parse('\x1b[<0;2;2M').events).toEqual([{ kind: 'click', col: 2, row: 2 }])
    // 松开（小写 m）的左键不算点击。
    expect(parse('\x1b[<0;2;2m').events).toEqual([])
    // 半截序列留到下一个 chunk 再拼。
    const first = parse('\x1b[<64;1')
    expect(first.events).toEqual([])
    expect(first.rest).toBe('\x1b[<64;1')
    expect(parse('0;5M').events).toEqual([]) // rest 不在这里，单独验证拼接
    // 键盘字节（方向键）不是鼠标序列，被忽略。
    expect(parse('\x1b[A\x1b[<65;1;1M').events).toEqual([{ kind: 'wheel-down', col: 1, row: 1 }])
})

test('TUI 构建：产出客户端 render 的单文件，process.env 保留，依赖 external', async () => {
    const { buildTui } = await import('../load/run')
    await buildTui()
    const bundle = readFileSync(join(root, 'cli', 'tui', 'dist', 'main.js'), 'utf8')
    // 客户端 render 函数（vue-tui 自定义渲染器要的），不是 SSR 的 ssrRender。
    expect(bundle).toContain('createVNode')
    expect(bundle).not.toContain('ssrRender')
    // process.env 没被浏览器构建换成 {}，AGENT_BASE 读得到。
    expect(bundle).toContain('process.env.AGENT_BASE')
    // 界面文字编进去了，依赖保持 external（产物被压缩，import 没空格，按包名找）。
    expect(bundle).toContain('Esc 打断')
    expect(bundle).toContain('@vue-tui/runtime')
    expect(bundle).toContain('frontend/stream')
}, 60000)
