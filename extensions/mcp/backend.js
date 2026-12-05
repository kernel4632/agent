/*
MCP 管理：连接配置写在 config.mcp，形状沿用旧版 { name, url, headers?, transport?, enabled? }。
core 1.4 不再内置 MCP 客户端，这里自己维护进程级连接池：
- tools()（expose 给 Agents）：把已启用且连得上的服务转成 agent-core 的工具对象，新会话 open 时装配；
- mcp.save / open / close：改名单或开关单条，改完把所有活会话的工具表刷新。
工具名沿用旧约定 `${服务名}_${工具名}`；来源记在 path（`mcp:服务名`），刷新时按它识别替换。
连不上的服务只记错误不挡别人：工具表里少这一家，设置页能从 mcp.list 的 states 里看到原因。
*/

import { createMCPClient } from '@ai-sdk/mcp'

/** @typedef {{ name: string, url?: string, transport?: string, headers?: Record<string, string>, enabled?: boolean }} Entry */
/** @typedef {import('@kernel4632/agent-core').Tool} Tool */

const pool = new Map()      // 服务名 → { client, tools: Tool[], source: Entry }
const failures = new Map()  // 服务名 → 最近一次连接失败的原因；连上或停用后清掉

/** @param {Entry} server */
async function build(server) {
    const client = await createMCPClient({
        transport: { type: server.transport === 'sse' ? 'sse' : 'http', url: /** @type {string} */ (server.url), headers: server.headers },
    })
    // 直取 MCP 的原始 JSON Schema，不经过 AI SDK 的 zod 转换：core 的 Tool 要的就是 JSONSchema7。
    const listed = await client.listTools()
    const tools = (listed.tools ?? []).map(one => ({
        name: `${server.name}_${one.name}`,
        description: one.description ?? '',
        parameters: one.inputSchema ?? { type: 'object', properties: {} },
        path: `mcp:${server.name}`,
        /** @param {Record<string, unknown>} args @param {{ signal: AbortSignal }} context */
        async run(args, context) {
            const result = await client.callTool({ name: one.name, arguments: args, options: { signal: context.signal } })
            const parts = Array.isArray(result.content) ? result.content : []
            const text = parts.filter(part => part.type === 'text').map(part => part.text).join('\n')
            if (result.isError) throw new Error(text || 'MCP 工具返回错误')
            return text || parts        // 文本直接给；图片等非文本内容原样给，让模型自己认
        },
    }))
    return { client, tools, source: server }
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    const { Store, Agents } = ctx

    /** @param {string} name */
    async function disconnect(name) {
        const hit = pool.get(name)
        pool.delete(name)
        await hit?.client.close().catch(() => { /* 断开失败不影响后续 */ })
    }

    /** @param {Entry} server */
    async function connect(server) {
        const hit = pool.get(server.name)
        const same = hit && JSON.stringify(hit.source) === JSON.stringify(server)
        if (same) return /** @type {{ tools: Tool[] }} */ (hit).tools
        if (hit) await disconnect(server.name)          // 配置变了：断开重连，跟旧 core 的行为一致
        const built = await build(server)               // 连不上从这里抛出去
        pool.set(server.name, built)
        failures.delete(server.name)                    // 这次连上了：之前记的失败原因作废
        return built.tools
    }

    // 刷新：按当前配置收敛连接池，然后把所有活会话的工具表换成「文件工具 + 最新 MCP 工具」。
    async function refresh() {
        const config = await Store.config()
        const wanted = new Map((/** @type {Entry[]} */ ((config.mcp ?? []))).filter(one => one.enabled !== false && one.url).map(one => [one.name, one]))
        for (const name of [...pool.keys()]) if (!wanted.has(name)) void disconnect(name)
        // 停用或删掉的条目不再挂着旧失败原因，否则列表会一直报「连接失败」。
        for (const name of [...failures.keys()]) {
            const current = (/** @type {Entry[]} */ (config.mcp ?? [])).find(one => one.name === name)
            if (!current || current.enabled === false || !current.url) failures.delete(name)
        }
        /** @type {Tool[]} */
        const tools = []
        /** @type {string[]} */
        const errors = []
        for (const server of wanted.values()) {
            try { tools.push(...await connect(server)) } catch (error) {
                const text = error instanceof Error ? error.message : String(error)
                failures.set(server.name, text)          // 记下来给设置页就地显示
                errors.push(`${server.name}: ${text}`)
            }
        }
        for (const current of Agents.all()) {
            const kept = current.agent.tools.filter(tool => !String(/** @type {any} */ (tool).path ?? '').startsWith('mcp:'))
            current.agent.tools = [...kept, ...tools]
        }
        return { tools, errors }
    }

    // Agents.open 每次装配工具都来要一遍；顺带把活会话同步成同一份。
    ctx.expose({ tools: async () => (await refresh()).tools })
    ctx.onDispose(() => { for (const name of [...pool.keys()]) void disconnect(name) })

    ctx.op('mcp.list', async (/** @type {{ id?: string }} */ {}) => {
        const list = /** @type {Entry[]} */ ((await Store.config()).mcp ?? [])
        /** @type {Record<string, { enabled: boolean, connected: boolean, error?: string }>} */
        const states = {}
        for (const one of list) states[one.name] = { enabled: one.enabled !== false, connected: pool.has(one.name), ...(failures.has(one.name) ? { error: failures.get(one.name) } : {}) }
        return { list, states }
    })

    ctx.op('mcp.save', async (/** @type {{ mcp: Entry[] }} */ { mcp }) => {
        const list = /** @type {Entry[]} */ (Array.isArray(mcp) ? mcp : [])
        const config = await Store.config()
        await Store.configure({ ...config, mcp: list })
        await refresh()                                 // 失败原因记在 failures 里，列表随后用 mcp.list 读到
        return list
    })

    ctx.op('mcp.open', async (/** @type {{ id?: string, name: string }} */ { name }) => {
        const config = await Store.config()
        const list = /** @type {Entry[]} */ ((config.mcp ?? []))
        if (!list.some(one => one.name === name)) throw new Error(`没有这条连接：${name}`)
        await Store.configure({ ...config, mcp: list.map(one => one.name === name ? { ...one, enabled: true } : one) })
        const { errors } = await refresh()
        const mine = errors.find(one => one.startsWith(`${name}:`))
        return { connected: !mine, error: mine?.slice(name.length + 2) }
    })

    ctx.op('mcp.close', async (/** @type {{ id?: string, name: string }} */ { name }) => {
        const config = await Store.config()
        const list = /** @type {Entry[]} */ ((config.mcp ?? []))
        await Store.configure({ ...config, mcp: list.map(one => one.name === name ? { ...one, enabled: false } : one) })
        await disconnect(name)
        await refresh()
        return { connected: false }
    })
}
