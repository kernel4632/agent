/*
端到端验证（不联网）：用假模型跑一遍真实的后端 + 全部模组。假模型和模组走同一个口子：包住 app.options。
确认：没模型时不创建 agent、模组加载（bridge / clock / settings）、agent-core 事件原样推给网页、
send 的开始和结束带上 agent-core 原样的返回值、before-ask 注入、第一次连上发 snapshot、
回复到一半刷新能从 tail 重放出草稿、断线重连只补漏掉的事件、
设置模组保存写回文件并推 settings:config、「当前模型」生效、获取模型列表、
bridge 起子进程走 JSON 行通信、网页构建带上模组前端和 settings.push。
*/

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
// 真正生效的配置文件路径：backend/config.ts 只在首次 import 时读一次 AGENT_CONFIG。
// 单独跑本文件时就是上面的 configPath；和 approve.test.ts 一起跑时它先 import，路径被它定下。
const { path: activeConfig } = await import('../backend/config')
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

beforeAll(async () => {
    await loadBackend(app)
    app.serve()
})

afterAll(() => {
    app.http.stop(true)
    upstream.stop(true)
})

test('加载器找到全部模组，模组改了后端', () => {
    // config 路径由最先 import 后端的测试文件定下（合并跑时是 approve.test.ts 的临时 config，disabled 为空），
    // 所以这里看到的是全部模组，包括 sessions（它的 backend 也可能已被 loadBackend 或它自己的测试文件加载）。
    const loaded = mods()
    const names = loaded.map(mod => mod.name)
    for (const name of [
        'approve',
        'bridge',
        'clock',
        'markdown',
        'sessions',
        'settings',
        'usage',
        'session-list',
        'session-groups',
        'session-tabs',
        'model-picker',
        'plus',
        'toolbar-slot',
        'composer-layout',
        'plan-build',
    ]) {
        expect(names).toContain(name)
    }
    expect(new Set(names).size).toBe(names.length)
    for (const [index, mod] of loaded.entries()) {
        for (const dependency of mod.requires) expect(names.slice(0, index)).toContain(dependency)
    }
    expect(app.tools.map(tool => tool.name)).toEqual(['now'])
})

test('plus 的真实消费者按 requires 加载，关闭 plus 会停用消费者', () => {
    const consumer = join(root, 'mods', 'plus-test-consumer')
    mkdirSync(consumer)
    writeFileSync(join(consumer, 'mod.json'), JSON.stringify({ requires: ['plus'] }))
    writeFileSync(
        join(consumer, 'package.json'),
        JSON.stringify({ name: 'mod-plus-test-consumer', dependencies: { 'mod-plus': 'workspace:*' } }),
    )
    const original = readFileSync(activeConfig, 'utf8')
    try {
        writeFileSync(activeConfig, JSON.stringify({ ...JSON.parse(original), disabled: [] }))
        const enabled = mods()
        expect(enabled.map(mod => mod.name).indexOf('plus-test-consumer')).toBeGreaterThan(
            enabled.map(mod => mod.name).indexOf('plus'),
        )
        writeFileSync(activeConfig, JSON.stringify({ ...JSON.parse(original), disabled: ['plus'] }))
        expect(mods().map(mod => mod.name)).not.toContain('plus-test-consumer')
    } finally {
        writeFileSync(activeConfig, original)
        rmSync(consumer, { recursive: true })
    }
})

test('关闭会话子功能保留基础能力，关闭基础能力自动停用依赖项', () => {
    const original = readFileSync(activeConfig, 'utf8')
    const enabledWithout = (...disabled: string[]) => {
        writeFileSync(activeConfig, JSON.stringify({ ...JSON.parse(original), disabled }))
        return mods().map(mod => mod.name)
    }
    try {
        const plain = enabledWithout('session-groups')
        expect(plain).toContain('session-list')
        expect(plain).not.toContain('session-groups')
        const single = enabledWithout('sessions')
        expect(single).not.toContain('session-list')
        expect(single).not.toContain('session-groups')
        expect(single).not.toContain('session-tabs')
        expect(single).toContain('markdown')
        expect(enabledWithout('settings')).not.toContain('model-picker')
        const basicComposer = enabledWithout('composer-layout')
        expect(basicComposer).not.toContain('composer-layout')
        expect(basicComposer).toContain('plus')
        expect(basicComposer).toContain('toolbar-slot')
        expect(basicComposer).toContain('model-picker')
        const withoutToolbar = enabledWithout('toolbar-slot')
        expect(withoutToolbar).not.toContain('toolbar-slot')
        expect(withoutToolbar).not.toContain('composer-layout')
        expect(withoutToolbar).not.toContain('model-picker')
        expect(withoutToolbar).not.toContain('plan-build')
        expect(withoutToolbar).not.toContain('usage')
        expect(withoutToolbar).toContain('plus')
        const withoutPlus = enabledWithout('plus')
        expect(withoutPlus).not.toContain('plus')
        expect(withoutPlus).not.toContain('composer-layout')
        expect(withoutPlus).toContain('toolbar-slot')
        expect(withoutPlus).toContain('model-picker')
        const withoutModelSettings = enabledWithout('settings')
        expect(withoutModelSettings).not.toContain('model-picker')
        expect(withoutModelSettings).toContain('toolbar-slot')
    } finally {
        writeFileSync(activeConfig, original)
    }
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

test('发一条消息：agent-core 的事件原样到达，工具经审批后跑，结束带上它原样的返回值', async () => {
    // now 工具调用被 approve 模组拦下等审批：先等到 approve:request，再允许，再等结束。
    const first = await listen(
        events => events.some(event => event.type === 'approve:request'),
        async () => expect((await fetch(`${base()}/api/send`, json('POST', { text: '几点了' }))).status).toBe(202),
    )
    const request = first.find(event => event.type === 'approve:request')
    // 带编号重连时，后端攒到第一条新事件才回响应头：先把 listen 挂上，再放行审批。
    const rest = listen(events => events.some(event => event.type === 'answer'), undefined, first.at(-1).id)
    await fetch(`${base()}/api/approve`, json('POST', { toolCallId: request.toolCallId, allow: true }))
    const events = [...first, ...(await rest)]
    const types = events.map(event => event.type)
    expect(types[1]).toBe('send')
    for (const type of [
        'before-ask',
        'request-start',
        'tool-call',
        'approve:request',
        'tool-run',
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
    expect(JSON.parse(readFileSync(activeConfig, 'utf8'))).toEqual(next)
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
    const { readFileSync: readSource } = await import('node:fs')
    const { plusMenu } = await import('../mods/plus/frontend/plus')
    const menuItem = { name: 'Plus 测试菜单项目', render: () => null }
    plusMenu.push(menuItem)
    expect(plusMenu).toContain(menuItem)
    expect(readSource(join(root, 'mods/plus/frontend/Plus.vue'), 'utf8')).toContain(
        '<component :is="item" v-for="(item, index) in plusMenu"',
    )
    const build = async (disabled: string[]) => {
        writeFileSync(activeConfig, JSON.stringify({ ...app.config, disabled }))
        const { build } = await import('vite')
        const outDir = join(home, `dist-${disabled.join('-')}`)
        await build({ ...(await viteConfig()), logLevel: 'error', build: { outDir, emptyOutDir: true } })
        const assets = join(outDir, 'assets')
        return readdirSync(assets)
            .filter(name => name.endsWith('.js'))
            .map(name => readFileSync(join(assets, name), 'utf8'))
            .join('\n')
    }
    const all = await build([])
    // 模组前端的字符串进了产物。
    for (const text of ['服务器时间', '/api/clock', '获取模型列表', '顶栏显示格式']) {
        expect(all.includes(text)).toBe(true)
    }
    // settings.push 填进去的模组名（加载器生成的 /@mods 脚本进了产物）。
    // rolldown（vite 8）用反引号存字符串、esbuild（vite 6）用双引号，正则都认。
    expect(/name:["`]clock["`]/.test(all)).toBe(true)
    expect(/name:["`]settings["`]/.test(all)).toBe(true)
    const withoutClock = await build(['clock'])
    expect(withoutClock.includes('顶栏显示格式')).toBe(false)
    expect(/name:["`]clock["`]/.test(withoutClock)).toBe(false)
    expect(withoutClock.includes('获取模型列表')).toBe(true)
    // 同时验证实际打包的模块图，避免普通列表静态导入已停用的分组功能。
    const plain = await build(['session-groups'])
    expect(plain).toContain('/api/sessions')
    expect(plain).not.toContain('取消置顶')
    const single = await build(['sessions'])
    expect(single).not.toContain('/api/sessions')
    expect(single).toContain('获取模型列表')
    const plainComposer = await build(['composer-layout'])
    expect(plainComposer).toContain('plus-sign')
    expect(plainComposer).toContain('获取模型列表')
    const noToolbar = await build(['toolbar-slot'])
    expect(noToolbar).toContain('发送消息')
    const noPlus = await build(['plus'])
    expect(noPlus).toContain('获取模型列表')
    const noPlanBuild = await build(['plan-build'])
    expect(noPlanBuild).toContain('获取模型列表')
    writeFileSync(activeConfig, JSON.stringify(app.config))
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

test('TUI 构建：产出客户端 render 的单文件，process.env 保留，原生渲染器 external', async () => {
    const { buildTui } = await import('../load/run')
    await buildTui()
    const bundle = readFileSync(join(root, 'cli', 'tui', 'dist', 'main.js'), 'utf8')
    // SFC 编成客户端 render（_sfc_render 用 createVNode），不是 SSR 的字符串渲染。
    expect(bundle).toContain('createVNode')
    expect(bundle).toContain('_sfc_render')
    // process.env 没被换成 {}，AGENT_BASE 读得到。
    expect(bundle).toContain('process.env.AGENT_BASE')
    // 界面文字编进去了；@opentui/core 原生渲染器保持 external；frontend 的 SSE 地址也内联进来了。
    expect(bundle).toContain('Esc 打断')
    expect(bundle).toContain('@opentui/core')
    expect(bundle).toContain('api/events')
}, 60000)
