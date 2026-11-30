/*
MCP 管理：连接配置写在 config.mcp。本扩展经宿主的 MCP 连服务器，把工具包成对象放进 agent.tools；核心不再管 MCP。
改名单后同步到已经打开的 Agent；开关一条就立刻开连或断开，并等这一条的结果。
*/

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    const { Store, Agents, MCP } = ctx
    /** @typedef {{ name: string, url?: string, enabled?: boolean, transport?: string, headers?: Record<string, string> }} McpServer */
    /** @typedef {{ list: McpServer[], clients: Map<string, any> }} Session */
    /** @type {Map<string, Session>} */
    const sessions = new Map()

    /** @param {string} id @param {McpServer[]} [list] */
    function session(id, list) {
        const current = sessions.get(id) ?? { list: list ?? [], clients: new Map() }
        if (list) current.list = list
        sessions.set(id, current)
        return current
    }

    /** @param {string} id @param {import('agent-backend').AgentCurrent['agent']} agent @param {McpServer[]} list */
    function sync(id, agent, list) {
        const { clients } = session(id, list)
        MCP.connect(list, clients)
        MCP.apply(agent, clients)
        for (const client of clients.values()) void client.pending.then(() => MCP.apply(agent, clients))
    }

    /** @param {McpServer[]} list */
    async function write(list) {
        const config = await Store.config()
        await Store.configure({ ...config, mcp: list })
        for (const current of Agents.all()) sync(current.agent.id, current.agent, list)
        return list
    }

    ctx.patch(Agents, 'open', original => async id => {
        const current = await original(id)
        if (!sessions.has(id)) {
            const config = await Store.config()
            const meta = await Store.meta(id)
            sync(id, current.agent, /** @type {McpServer[]} */ (config.mcp ?? meta.mcp ?? []))
        }
        return current
    })
    ctx.patch(Agents, 'drop', original => id => {
        const held = sessions.get(id)
        if (held) { sessions.delete(id); void MCP.close(held.clients) }
        return original(id)
    })

    ctx.op('mcp.list', async (/** @type {{ id?: string }} */ { id } = {}) => {
        const list = (await Store.config()).mcp ?? []
        const current = id ? sessions.get(id) : undefined
        /** @type {Record<string, { enabled: boolean, status?: string, error?: string }>} */
        const states = {}
        if (current) {
            for (const server of current.list) {
                const client = current.clients.get(server.name)
                states[server.name] = { enabled: server.enabled !== false, ...(client ? { status: client.status, error: client.error } : {}) }
            }
        }
        return { list, states }
    })
    ctx.op('mcp.save', async (/** @type {{ mcp: Array<Record<string, unknown>> }} */ { mcp }) => write(/** @type {McpServer[]} */ (Array.isArray(mcp) ? mcp : [])))
    ctx.op('mcp.open', async (/** @type {{ id: string, name: string }} */ { id, name }) => {
        const current = await Agents.open(id)
        const { list, clients } = session(id)
        const index = list.findIndex(server => server.name === name)
        if (index < 0) return { name, found: false, enabled: false, connected: false }
        list[index] = { ...list[index], enabled: true }
        if (clients.get(name)?.status === 'failed') clients.delete(name)
        sync(id, current.agent, list)
        const client = clients.get(name)
        await client?.pending
        MCP.apply(current.agent, clients)
        await write(list)
        if (client?.status === 'ready' && clients.get(name) === client) return { name, found: true, enabled: true, connected: true }
        return { name, found: true, enabled: true, connected: false, error: client?.error ?? '等待期间这条连接被关闭或替换' }
    })
    ctx.op('mcp.close', async (/** @type {{ id: string, name: string }} */ { id, name }) => {
        const current = await Agents.open(id)
        const { list, clients } = session(id)
        const index = list.findIndex(server => server.name === name)
        if (index >= 0) list[index] = { ...list[index], enabled: false }
        const closed = await MCP.close(clients, name)
        MCP.apply(current.agent, clients)
        await write(list)
        return { name, found: index >= 0, enabled: false, closed }
    })

    ctx.onDispose(() => { for (const held of sessions.values()) void MCP.close(held.clients); sessions.clear() })
}
