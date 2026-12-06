/*
Agent 实例：创建、读取、发送、停止、压缩、换模型、截断历史。
agent-core 是唯一循环、唯一写历史的；这里只装配实例，把 core 事件原样交给 Stream，把 message 交给 Store 落盘。
同一会话一次只跑一件事，正在跑时再 send / compact 抛 status 409。进程重启后不自动续跑。
send / compact 在任务开始后立刻返回，调用方用 Agents.done(id) 等待结束。
*/

import { Agent } from '@kernel4632/agent-core'
import { Store } from './Store.js'
import { Models } from './Models.js'
import { Stream } from './Stream.js'

const agents = new Map()
const jobs = new Map()
const reserved = new Set()
let extras = { tools: () => [], mcp: () => [] }                         // 由 server 注入：避免同层 import Extension

function busy() {
    const error = new Error('正在运行')
    error.status = 409
    throw error
}

function idle(id) {
    if (jobs.has(id) || reserved.has(id)) busy()
}

function rest(config) {
    const { providers, models, ...shared } = config
    return shared
}

// 把 meta + config 装配成 open/configure 要的实例字段。模型没配好时 fault 写明原因，
// 会话照常打开（界面和设置都能用），真正发请求时由 fault 拦住。
function options(meta, config) {
    const modelId = meta.model || config.models?.chat
    const models = Models.list(config)
    const shared = { ...rest(config), contextRatio: meta.contextRatio, ratios: meta.ratios ?? {} }
    let resolved
    let fault = ''
    try {
        resolved = Models.resolve(config, modelId, meta.effort)
    } catch (error) {
        fault = error.message ?? String(error)
        resolved = { model: modelId || 'unset', baseURL: '', apiKey: '', protocol: 'chat' }
    }
    // 压缩模型是独立配置：解析失败不影响对话，只是没配（走 core 默认，用当前模型总结）。
    let compact
    try {
        const compactId = config.models?.compact
        if (compactId) compact = Models.compact(Models.resolve(config, compactId))
    } catch { /* 压缩模型配坏了当没配 */ }
    return { model: modelId || '', effort: meta.effort, models, fault, config: { ...shared, ...resolved, ...(compact ? { compact } : {}) } }
}

// 跑一件异步工作并广播 run 帧。job 只记进 jobs 表（done(id) 从表里等）；
// 本函数的 Promise 在 job 注册完成即 resolve，不等工作结束——send/compact 要「任务开始即返回」。
async function launch(id, work) {
    const { agent } = await Agents.open(id)
    const job = (async () => {
        Stream.emit(id, 'run', { state: 'start' })
        try {
            const answer = await work(agent)
            Stream.emit(id, 'run', { state: 'end', answer })
            return answer
        } catch (error) {
            Stream.emit(id, 'run', error.kind === 'aborted' ? { state: 'stopped' } : { state: 'error', message: error.message ?? String(error) })
            throw error
        } finally { jobs.delete(id) }
    })()
    jobs.set(id, job)
    job.catch(() => {})                                                 // 已记进 jobs 的拒绝不再向上抛；调用方用 done(id) 等待
}

export const Agents = {
    setup(next) { extras = { ...extras, ...next } },
    all() { return [...agents.values()] },

    async open(id) {
        const hit = agents.get(id)
        if (hit) return hit
        await Store.ensure(id)
        const [config, meta, history] = await Promise.all([Store.config(), Store.meta(id), Store.history(id)])
        const resolved = options(meta, config)
        // core 1.4：tools 是工具对象数组。文件工具由 Agent.Tool.load 加载（getter 热读，改文件下一轮生效）；
        // MCP 工具由 mcp 扩展把已连上的服务转成对象交过来（core 不再内置 MCP 客户端）。
        const [loaded, remote] = await Promise.all([Agent.Tool.load(extras.tools()), Promise.resolve().then(() => extras.mcp())])
        const agent = Agent.create({ id, history, tools: [...loaded, ...remote], ...resolved.config })
        const current = { agent, model: resolved.model, effort: resolved.effort, models: resolved.models, fault: resolved.fault }
        agents.set(id, current)
        return current
    },

    get(id) { return agents.get(id) },
    done(id) { return jobs.get(id) ?? Promise.resolve() },
    running(id) { return jobs.has(id) || reserved.has(id) },

    // 快照是同步的：调用方必须先 open，再在同一同步步骤里 subscribe + snapshot。
    snapshot(id) {
        const current = agents.get(id)
        if (!current) throw new Error(`Agent ${id} 尚未打开`)
        return { history: current.agent.history, tail: Stream.tail(id), running: Agents.running(id), retryUntil: Stream.retryDeadline(id), model: current.model, effort: current.effort, models: current.models, ...(current.fault ? { fault: current.fault } : {}) }
    },

    callbacks(id) {
        return {
            onEvent(event) {
                if (event.type === 'before-ask') return                   // 注入时机不是给用户看的；inject 字段也没法序列化
                const written = event.type === 'message' ? Store.appendHistory(id, event.message) : undefined
                if (event.type === 'step') {
                    const current = agents.get(id)
                    if (current) void Store.touch(id, { ratios: current.agent.ratios, contextRatio: current.agent.contextRatio })
                }
                Stream.add(id, event)
                return written
            },
        }
    },

    async send(id, { input, cut } = {}) {
        idle(id)
        reserved.add(id)                        // 占住运行锁直到 launch 把 job 记进 jobs，防并发 send 双开
        try {
            const current = await Agents.open(id)
            if (current.fault) {
                const error = new Error(current.fault)
                error.status = 400
                throw error
            }
            if (cut) await Agents.cut(id, cut, true)
            await launch(id, agent => agent.send(input, Agents.callbacks(id)))
        } finally { reserved.delete(id) }
    },

    async compact(id) {
        idle(id)
        reserved.add(id)                        // 同上：open 到 launch 之间的窄窗
        try {
            await launch(id, agent => agent.compact(Agents.callbacks(id)))
        } finally { reserved.delete(id) }
    },

    async stop(id) {
        const current = await Agents.open(id)
        const result = await current.agent.stop()
        await Agents.done(id).catch(() => {})
        return result
    },

    async configure(id, { model, effort } = {}) {
        const current = await Agents.open(id)
        const config = await Store.config()
        const meta = await Store.touch(id, { ...(model !== undefined ? { model } : {}), ...(effort !== undefined ? { effort } : {}) })
        current.model = meta.model || current.model
        current.effort = meta.effort
        current.models = Models.list(config)
        current.agent.config = { ...current.agent.config, ...Models.resolve(config, current.model, current.effort) }
        current.fault = ''
        return { model: current.model, effort: current.effort }
    },

    // 把历史截到这条消息之前（含它自己），并整份重写 jsonl。held 表示调用方已经占住运行锁（send 里改写重发）。
    async cut(id, messageId, held = false) {
        if (!held) idle(id)
        const current = await Agents.open(id)
        const index = current.agent.history.findIndex(message => message.id === messageId)
        if (index < 0) { const error = new Error(`找不到消息 ${messageId}`); error.status = 404; throw error }
        current.agent.history.splice(index)
        Stream.clear(id)
        await Store.rewriteHistory(id, current.agent.history)
        Stream.emit(id, 'cut', { history: current.agent.history })
    },

    // 丢掉内存里的实例，下次 open 从磁盘再读（测试或配置重载用）。
    drop(id) {
        agents.delete(id)
        jobs.delete(id)
        reserved.delete(id)
        Stream.clear(id)
    },

    // 删掉会话：先停再从内存和磁盘拿走。
    async remove(id) {
        if (jobs.has(id) || reserved.has(id)) busy()
        const current = agents.get(id)
        if (current) await current.agent.stop().catch(() => {})
        Agents.drop(id)
        await Store.remove(id)
    },
}
