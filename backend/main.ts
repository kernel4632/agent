/*
后端：把 agent-core 包成一个单会话的网页服务。
app 是普通对象，字段都可以直接读写，下一次请求就生效：
    app.agent    agent-core 实例，就是这一个会话
    app.tools    给模型用的工具，直接 push
    app.routes   'GET /api/xxx' → 处理函数
    app.ask      发一条消息
    app.onEvent  agent-core 的每个事件先经过这里，再推给网页

    import { app } from 'backend'
    app.serve()
*/

import { Agent, type Event, type Tool } from '@kernel4632/agent-core'
import { existsSync, readFileSync } from 'node:fs'
import { join, normalize } from 'node:path'

type Handler = (request: Request) => Response | Promise<Response>

const root = join(import.meta.dir, '..')
const dist = join(root, 'frontend/dist')
const configPath = process.env.AGENT_CONFIG ?? join(root, 'config.json')
const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {}
const clients = new Set<ReadableStreamDefaultController>()
const encoder = new TextEncoder()

// 推给所有打开的网页；已关掉的连接顺手移走。
function push(event: unknown) {
    const line = encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
    for (const client of clients) {
        try { client.enqueue(line) } catch { clients.delete(client) }
    }
}

export const app = {
    config,
    // 聊天场景：模型回完一次不调工具就结束（agent-core 默认会再追问 3 轮）。config.json 里写 loop 可以改。
    agent: Agent.create({ loop: { idleRounds: 1 }, ...config }),
    tools: [] as Tool[],
    routes: new Map<string, Handler>(),
    running: false,

    onEvent(event: Event): unknown {
        push(event)
        return undefined
    },

    async ask(text: string) {
        app.agent.tools = app.tools
        return app.agent.send(text, { onEvent: event => app.onEvent(event) })
    },

    serve(port = Number(process.env.PORT ?? 3000)) {
        return Bun.serve({ port, hostname: '127.0.0.1', idleTimeout: 0, fetch: handle })
    },
}

async function handle(request: Request) {
    const url = new URL(request.url)
    const route = app.routes.get(`${request.method} ${url.pathname}`)
    if (route) return route(request)
    return file(url.pathname)
}

// 构建好的前端页面；找不到的路径都回首页。
async function file(path: string) {
    const target = normalize(join(dist, path))
    const found = Bun.file(target.startsWith(dist) ? target : dist)
    if (path !== '/' && await found.exists()) return new Response(found)
    const index = Bun.file(join(dist, 'index.html'))
    if (await index.exists()) return new Response(index)
    return new Response('前端还没构建：先运行 bun start', { status: 404 })
}

app.routes.set('GET /api/events', () => {
    let self: ReadableStreamDefaultController
    const stream = new ReadableStream({
        start(controller) {
            self = controller
            clients.add(controller)
            controller.enqueue(encoder.encode(': connected\n\n'))   // 先发一行，网页那边的连接才算建立
        },
        cancel() { clients.delete(self) },
    })
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } })
})

app.routes.set('GET /api/history', () => Response.json({ history: app.agent.history, running: app.running }))

app.routes.set('POST /api/send', async request => {
    if (app.running) return Response.json({ error: '正在回复，先停止再发' }, { status: 409 })
    const { text } = await request.json()
    app.running = true
    push({ type: 'running', running: true })
    // 出错已由 agent-core 写进 history 并推给网页，这里只负责收尾。
    app.ask(text).catch(() => {}).finally(() => {
        app.running = false
        push({ type: 'running', running: false })
    })
    return Response.json({ ok: true }, { status: 202 })
})

app.routes.set('POST /api/stop', async () => Response.json(await app.agent.stop()))
