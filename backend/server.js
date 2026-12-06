/*
路由表 + 启动：每条路由一行对应一个业务方法。用 Bun.serve 自带路由，不再引入 HTTP 框架。
推送通道是 GET SSE：连上先发 snapshot，再推 core / run / 扩展事件。send、compact、stop、configure 只走 POST。
扩展前端按名字打包后从这里发出去。

调用示例：
    import { create, wire } from './server.js'
    wire()                                  // 挂扩展钩子（幂等，重复挂无害；测试和 main 都会调）
    const server = create({ port: 0 })      // 起服务，返回 Bun.Server
*/

import { Agent } from '@kernel4632/agent-core'
import { Agents } from './features/Agents.js'
import { Stream } from './features/Stream.js'
import { Store } from './features/Store.js'
import { Models } from './features/Models.js'
import { Extension } from './features/Extension.js'
import { Loader } from './features/Loader.js'

const encoder = new TextEncoder()

function json(data, status = 200) {
    return Response.json(data, { status })
}

// 统一接错：指令抛的错带 status（用户能自己改的，如 400/404/409）就照发原因；
// 没带的是程序自己的故障，按 500 发。有它在，路由里不再写 try/catch。
function fail(error) {
    return json({ error: error.message ?? String(error) }, error.status ?? 500)
}

// 读请求体。没有体（空请求）当 {}；带了体但不是合法 JSON 是用户填错了，明确报 400。
async function read(request) {
    const text = await request.text().catch(() => '')
    if (!text) return {}
    try { return JSON.parse(text) } catch {
        const error = new Error('请求体不是合法 JSON')
        error.status = 400
        throw error
    }
}

function frame(name, data) {
    return encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
}

async function stream(id, request) {
    await Agents.open(id)
    const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const send = (name, data) => writer.write(frame(name, data)).catch(() => {})
    const unsubscribe = Stream.subscribe(id, send)
    send('snapshot', Agents.snapshot(id))
    const close = () => { unsubscribe(); writer.close().catch(() => {}) }
    request.signal.addEventListener('abort', close, { once: true })
    return new Response(readable, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' } })
}

async function frontend(name) {
    const code = await Loader.bundle(name)
    if (!code) return json({ error: `没有 ${name} 的前端入口` }, 404)
    const body = `const __agentVue__ = globalThis.__agentVue__;\n${code}`
    return new Response(body, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } })
}

// POST 路由共用的一副骨架：接错、包 JSON。每条路由只写自己的业务那一行；send/compact 传 202。
async function action(handler, status = 200) {
    try { return json(await handler(), status) } catch (error) { return fail(error) }
}

export function wire() {
    Agents.setup({ tools: () => Extension.paths(), mcp: () => Extension.use('mcp')?.tools() ?? [] })   // 幂等：每次 wire 覆盖同一份注入，重复挂无害
    Loader.hook({
        targets: { Agents, Stream, Store, Models, Extension, Loader },
        push: (id, event, data) => Stream.emit(id, event, data),
        // core 1.4 的 agent.tools 是工具对象数组：登记时 load 成对象再挂到活会话上，撤销按来源路径过滤（MCP 工具没有 path，不受影响）。
        tool: async (path) => {
            const [one] = await Agent.Tool.load([path])
            for (const current of Agents.all()) if (one && !current.agent.tools.some(tool => tool.path === path)) current.agent.tools = [...current.agent.tools, one]
        },
        untool: (path) => { for (const current of Agents.all()) current.agent.tools = current.agent.tools.filter(tool => tool.path !== path) },
    })
}

export function create(options = {}) {
    wire()
    return Bun.serve({
        port: options.port ?? (Number(process.env.PORT) || 3000),
        hostname: options.hostname ?? '127.0.0.1',
        // SSE 长连接空闲不发数据是常态（等事件），默认 10 秒 idleTimeout 会把它掐断并连累服务退出。
        idleTimeout: 255,                    // Bun 的单位是秒，255 是上限
        routes: {
            '/api/agent/:id/stream': request => stream(request.params.id, request).catch(fail),
            '/api/agent/:id/send': { POST: request => action(async () => { await Agents.send(request.params.id, await read(request)); return { ok: true } }, 202) },
            '/api/agent/:id/compact': { POST: request => action(async () => { await Agents.compact(request.params.id); return { ok: true } }, 202) },
            '/api/agent/:id/stop': { POST: request => action(() => Agents.stop(request.params.id)) },
            '/api/agent/:id/configure': { POST: request => action(() => Agents.configure(request.params.id, read(request))) },
            '/api/extensions': () => json(Loader.entries()),
            '/api/extensions/inspect': () => json(Loader.inspect()),
            '/api/extensions/:name/frontend.js': request => frontend(request.params.name).catch(fail),
            '/api/op/:name': { POST: request => action(() => Extension.invoke(request.params.name, read(request))) },
        },
    })
}

if (import.meta.main) {
    wire()
    await Loader.start()
    const server = create()
    console.log(`agent backend ${server.url}`)
}
