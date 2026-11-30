/*
MCP：宿主侧的远程工具连接。按名单在后台连服务器，把已就绪的工具包成核心认的工具对象。
连接本身是同步的（该开的开、该关的关），从不 await；只有 mcp.open 的调用方会等某一条的 pending。
一台慢或坏的服务器不该让对话多等。工具名加 `${server.name}_` 前缀，避免不同服务器的同名工具互相覆盖。
*/

import { asSchema } from 'ai'
import { createMCPClient } from '@ai-sdk/mcp'

export const MCP_TIMEOUT = 15000

/*
wrap：把 @ai-sdk/mcp 的工具表收成核心认的工具对象。run 把 signal 传给客户端，stop() 时就能被中断。
*/
export async function wrap(server, tools) {
    return Promise.all(Object.entries(tools).map(async ([name, tool]) => ({
        name: `${server}_${name}`,
        description: tool.description ?? name,
        parameters: await asSchema(tool.inputSchema).jsonSchema,
        run: (args, { signal, toolCallId }) => tool.execute(args, { abortSignal: signal, toolCallId, messages: [] }),
        toModelOutput: tool.toModelOutput,
    })))
}

/*
connect：同步对齐 clients 与 servers。enabled: false 或不在名单里的断开；配置变了就重建；新出现的在后台开连。
返回值没有——调用方在 pending 兑现后再从 clients 里取已包好的工具。
*/
export function connect(servers, clients) {
    const wanted = new Map(servers.filter(server => server.enabled !== false && server.url).map(server => [server.name, server]))
    for (const [name, client] of clients) if (!wanted.has(name)) { clients.delete(name); void client.close().catch(() => {}) }
    for (const server of wanted.values()) {
        const key = JSON.stringify([server.url, server.headers ?? {}, server.transport ?? 'http'])
        const existing = clients.get(server.name)
        if (existing?.key === key) continue
        if (existing) { clients.delete(server.name); void existing.close().catch(() => {}) }
        const entry = { key, status: 'connecting', wrapped: [], pending: Promise.resolve(), close: async () => {} }
        clients.set(server.name, entry)
        const attempt = (async () => {
            const client = await createMCPClient({ transport: { type: server.transport ?? 'http', url: server.url, headers: server.headers } })
            try { return { client, tools: await client.tools() } } catch (error) { void client.close().catch(() => {}); throw error }
        })()
        entry.pending = (async () => {
            let timer
            const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`连接超时（${MCP_TIMEOUT}ms）`)), MCP_TIMEOUT); timer.unref?.() })
            try {
                const { client, tools } = await Promise.race([attempt, timeout])
                if (clients.get(server.name) !== entry) { void client.close().catch(() => {}); return }
                Object.assign(entry, { status: 'ready', wrapped: await wrap(server.name, tools), close: () => client.close() })
            } catch (error) {
                void attempt.then(({ client }) => client.close()).catch(() => {})
                if (clients.get(server.name) !== entry) return
                Object.assign(entry, { status: 'failed', error: error?.message ?? String(error) })
            } finally { clearTimeout(timer) }
        })()
    }
}

/*
close：立即断开。给了 name 只断这一条，不给就清空。返回是否真的断了一条已连上的连接。
先移出缓存再关：连接中的那次连上后发现自己已不在缓存，会自己关掉。
*/
export async function close(clients, name) {
    const picked = name === undefined ? [...clients.values()] : clients.has(name) ? [clients.get(name)] : []
    if (name === undefined) clients.clear()
    else clients.delete(name)
    await Promise.all(picked.map(client => client.close().catch(() => {})))
    return picked.some(client => client.status === 'ready')
}

// 把已经包好的 MCP 工具接到 agent.tools 上，文件工具（带 path）原样保留。
export function apply(agent, clients) {
    const files = agent.tools.filter(tool => typeof tool.path === 'string')
    const remote = []
    for (const client of clients.values()) if (client.status === 'ready') remote.push(...client.wrapped)
    agent.tools = [...files, ...remote]
}

export const MCP = { wrap, connect, close, apply }
