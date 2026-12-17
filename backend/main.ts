/*
后端：把 agent-core 包成一个单会话的网页服务（Elysia）。
app 是普通对象，字段都可以直接读写：
    app.config     整个 config.json；core 那一块交给 agent-core
    app.agent      agent-core 实例，就是这一个会话
    app.tools      给模型用的工具，直接 push
    app.http       Elysia 实例，直接 app.http.get('/api/xxx', ...) 加接口
    app.ask        发一条消息
    app.onEvent    agent-core 的每个事件先经过这里，再推给网页
    app.configure  整份换掉配置：写回 config.json，并让 core 立即生效

推送只有一条 GET /api/events：每次连上（第一次或重连）先发一条 snapshot（历史、是否在回复、正在写出的回复、配置），之后发增量事件。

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
const listeners = new Set<(event: unknown) => void>()

// core 里除了 port 都原样交给 agent-core。基座默认答完一次就停（agent-core 默认要连续 3 轮不调工具才停）。
// agent-core 创建时必须有模型名；还没配置时先放占位名，发消息时 agent-core 会把模型错误写进聊天记录。
function options(core: Config = {}): CoreConfig {
    const { port, ...rest } = core
    return { ...rest, model: rest.model || 'unset', loop: { idleRounds: 1, ...rest.loop } }
}

// 推给所有连着的网页，并顺手记下正在写出的回复，重连时放进 snapshot。
function push(event: any) {
    if (event.type === 'text' && !event.compact) app.draft += event.text
    else if (event.type === 'message' || event.type === 'request-error') app.draft = ''
    for (const listener of listeners) listener(event)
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
        app.agent.config = options(next.core)
        push({ type: 'config', config: next })
    },

    serve(port = Number(process.env.PORT ?? app.config.core?.port ?? 3000)) {
        return app.http.listen({ port, hostname: '127.0.0.1', idleTimeout: 0 })
    },
}

const snapshot = () => ({ history: app.agent.history, running: app.running, draft: app.draft, config: app.config })

app.http.get('/api/events', async function* ({ request }) {
    const inbox: unknown[] = []
    let wake = () => {}
    const listener = (event: unknown) => { inbox.push(event); wake() }
    request.signal.addEventListener('abort', () => wake())
    listeners.add(listener)
    try {
        yield sse({ event: 'snapshot', data: snapshot() })
        while (!request.signal.aborted) {
            while (inbox.length) yield sse({ data: inbox.shift() })
            await new Promise<void>(resolve => { wake = resolve })
        }
    } finally {
        listeners.delete(listener)
    }
})

app.http.post('/api/send', ({ body, status }) => {
    if (app.running) return status(409, { error: '正在回复，先停止再发' })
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
