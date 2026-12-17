/*
后端：把 agent-core 包成一个单会话的网页服务（Elysia）。
app 是普通对象，字段都可以直接读写：
    app.config     整个 config.json；core 那一块交给 agent-core
    app.agent      agent-core 实例，就是这一个会话
    app.tools      给模型用的工具，直接 push
    app.http       Elysia 实例，直接 app.http.get('/api/xxx', ...) 加接口
    app.ask        发一条消息
    app.onEvent    agent-core 的每个事件先经过这里，再推给网页
    app.configure  整份换掉配置：写回 config.json，调 app.apply，再推给网页
    app.apply      让一份配置生效：把 core 交给 agent-core。模组包住它，加上自己的覆盖（比如选中的模型）
    app.model      现在用的模型名；还没配置模型时是空字符串，网页据此禁用发送

推送只有一条 GET /api/events。每条推送带编号「启动标记:序号」，后端留住最近的事件：
- 重连时浏览器带上最后收到的编号（Last-Event-ID 请求头，或 ?last=），后端只补发之后的事件；
- 第一次打开、后端重启过（启动标记变了）、或漏得太多已经不在缓存里，才发一条 snapshot（历史、是否在回复、正在写出的回复、配置、模型名）。

    import { app } from 'backend'
    app.serve()
*/

import { Agent, type Config as CoreConfig, type Event, type Tool } from '@kernel4632/agent-core'
import { Elysia, sse } from 'elysia'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, normalize } from 'node:path'

type Config = Record<string, any>

const root = join(import.meta.dir, '..')
const dist = join(root, 'frontend/dist')
const configPath = process.env.AGENT_CONFIG ?? join(root, 'config.json')
const config: Config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {}
const listeners = new Set<() => void>()
const epoch = Date.now().toString(36)                     // 启动标记：后端重启后变，网页据此知道缓存里的旧事件没了
const recent: { seq: number, event: unknown }[] = []      // 最近的推送，重连时补发
const keep = 10000
let seq = 0

// agent-core 创建时必须有模型名；还没配置时先放这个占位名，app.model() 把它当成「没有模型」。
const unset = 'unset'

// core 里除了 port 都原样交给 agent-core。基座默认答完一次就停（agent-core 默认要连续 3 轮不调工具才停）。
function options(core: Config = {}): CoreConfig {
    const { port, ...rest } = core
    return { ...rest, model: rest.model || unset, loop: { idleRounds: 1, ...rest.loop } }
}

// 编号后存进缓存再通知所有连着的网页；顺手记下正在写出的回复，第一次打开时放进 snapshot。
function push(event: any) {
    if (event.type === 'text' && !event.compact) app.draft += event.text
    else if (event.type === 'message' || event.type === 'request-error') app.draft = ''
    recent.push({ seq: ++seq, event })
    if (recent.length > keep) recent.shift()
    for (const listener of listeners) listener()
}

export const app = {
    config,
    agent: Agent.create(options(config.core)),
    tools: [] as Tool[],
    http: new Elysia(),
    running: false,
    draft: '',

    onEvent(event: Event): unknown {
        push(event)
        return undefined
    },

    async ask(text: string) {
        app.agent.tools = app.tools
        return app.agent.send(text, { onEvent: event => app.onEvent(event) })
    },

    configure(next: Config) {
        writeFileSync(configPath, JSON.stringify(next, null, 2))
        app.config = next
        app.apply(next)
        push({ type: 'config', config: next, model: app.model() })
    },

    apply(next: Config) {
        app.agent.config = options(next.core)
    },

    // 模型名可以是字符串，也可以是 AI SDK 模型实例（取它的 modelId）。
    model(): string {
        const model: any = app.agent.config.model
        if (typeof model !== 'string') return model?.modelId ?? 'custom'
        return model === unset ? '' : model
    },

    serve(port = Number(process.env.PORT ?? app.config.core?.port ?? 3000)) {
        return app.http.listen({ port, hostname: '127.0.0.1', idleTimeout: 0 })
    },
}

const snapshot = () => ({ history: app.agent.history, running: app.running, draft: app.draft, config: app.config, model: app.model() })

// 「最后收到的编号」是这次启动发出的、且不超前，就从它之后补发；否则（第一次、重启过）返回 null，改发 snapshot。
function resume(last: string | null) {
    const [mark, number] = (last ?? '').split(':')
    const after = Number(number)
    return mark === epoch && Number.isInteger(after) && after <= seq ? after : null
}

app.http.get('/api/events', async function* ({ request, query }) {
    let wake = () => {}
    const listener = () => wake()
    request.signal.addEventListener('abort', listener)
    listeners.add(listener)
    try {
        let after = resume(request.headers.get('last-event-id') ?? query.last ?? null)
        while (!request.signal.aborted) {
            // 编号是连续的，按位置直接取下一条；取不到说明落后太多、已被挤出缓存，退回发 snapshot。
            if (after !== null && after < seq && !recent[after + 1 - recent[0].seq]) after = null
            if (after === null) {
                after = seq
                yield sse({ id: `${epoch}:${seq}`, event: 'snapshot', data: snapshot() })
                continue
            }
            if (after < seq) {
                const item = recent[after + 1 - recent[0].seq]
                after = item.seq
                yield sse({ id: `${epoch}:${item.seq}`, data: item.event })
                continue
            }
            await new Promise<void>(resolve => { wake = resolve })
        }
    } finally {
        listeners.delete(listener)
    }
})

app.http.post('/api/send', ({ body, status }) => {
    if (app.running) return status(409, { error: '正在回复，先停止再发' })
    if (!app.model()) return status(400, { error: '还没有选择模型' })
    const { text } = body as { text: string }
    app.running = true
    push({ type: 'running', running: true })
    // 出错已由 agent-core 写进 history 并推给网页，这里只负责收尾。
    app.ask(text).catch(() => {}).finally(() => {
        app.running = false
        app.draft = ''
        push({ type: 'running', running: false })
    })
    return status(202, { ok: true })
})

app.http.post('/api/stop', () => app.agent.stop())

// 其余路径给构建好的前端页面；找不到的文件都回首页。
app.http.get('/*', async ({ path }) => {
    const target = normalize(join(dist, path))
    const found = Bun.file(target.startsWith(dist) ? target : dist)
    if (path !== '/' && await found.exists()) return found
    const index = Bun.file(join(dist, 'index.html'))
    if (await index.exists()) return index
    return new Response('前端还没构建：先运行 bun start', { status: 404 })
})
