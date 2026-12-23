/*
后端本体：用 Elysia 把 agent-core 包成一个单会话的网页服务。agent-core 发什么就原样推给网页，后端不加工。

app 上有什么（模组 import 它，直接改字段）：
    app.config     整份 config.json（读写见 config.ts）
    app.agent      agent-core 实例，就是这一个会话；还没有模型时是 null，有了模型才创建
    app.http       Elysia 实例，直接 app.http.get('/api/xxx', ...) 加接口
    app.run        正在跑的那次 send 的编号；没在跑是 null
    app.stream     推送缓存：epoch（启动标记）、seq（最后序号）、tail、recent（最近的推送）、listeners（连着的网页）、keep（缓存容量）、deliver()（补发规则）
    app.approvals  正在等用户决定的工具审批（toolCallId → 待决定）
    app.apply      让一份配置生效：按 config.core 创建或更新 agent
    app.approve    对某个等待中的工具审批做决定：放行，或调用 deny() 拒绝
    app.clearApprovals 清掉所有等待中的审批（停止、新消息、这次 send 结束时）
    app.ask        发一条消息（就是 agent.send）
    app.onEvent    agent-core 的每个事件先经过这里，再推给网页；模组包住它拦截
    app.push       推一条事件给所有网页；模组也用它推自己的事件（名字带上模组名，比如 settings:config）
    app.snapshot() 第一次连上时给网页的完整状态：history、是否有 agent、正在跑的编号、等待中的审批、tail
    app.serve      让配置生效 → 挂网页接口（api.ts 的 routes）→ 开始监听

推给网页的事件：agent-core 的事件原样转发，外加 send() 这次调用本身的开始和结束：
    { type: 'send', run, text }                         调用了 agent.send
    { type: 'answer', run, answer }                     send 返回了，answer 是 agent-core 原样的返回值
    { type: 'error', run, error }                       send 抛错了，error 是 agent-core 的错误（kind、message……）
    { type: 'ready' }                                   有了模型，agent 创建好了
    { type: 'tool-approve', toolCallId, toolName }      agent-core 的审批请求（deny 函数经 JSON 会丢）
    { type: 'approval-done', toolCallId, allowed }      某个工具审批已有结果

编号和补发规则（接口在 api.ts）：每条推送带编号「启动标记:序号」，后端留住最近 app.stream.keep 条事件：
- 重连时网页带上最后收到的编号（标准 Last-Event-ID 请求头），后端只补发它之后的事件；
- 第一次打开、后端重启过（启动标记 app.stream.epoch 变了）、或漏得太多已经不在缓存里，才发一条 snapshot：
  agent-core 的 history、是否有 agent、正在跑的编号、等待中的审批，以及 tail（这次 send 里最后一条 message 之后的
  agent-core 事件，history 里还没有的部分）。网页把 tail 按顺序重放一遍，正在写出的回复就回来了。

    import { app } from 'backend'
    app.serve()
*/

import { Agent, type Config as CoreConfig, type Event } from '@kernel4632/agent-core'
import { Elysia } from 'elysia'
import { routes } from './api'
import { read, type Config } from './config'

export type { CoreConfig }

// 推给网页的一条事件：agent-core 的事件，或本项目、模组自己的事件。
export type Pushed = Event | { type: string; [key: string]: unknown }

// 推给网页的一帧：id 是编号「启动标记:序号」；event 缺省是 'message'，snapshot 有自己的名字。
export interface Frame {
    id: string
    event?: string
    data: unknown
}

// 推送缓存：app.push 往里写，deliver() 按编号读它补发。
export interface Stream {
    epoch: string // 启动标记：后端重启后变，网页据此知道缓存里的旧事件没了
    listeners: Set<() => void> // 每个连着的网页一个唤醒函数
    recent: Map<number, Pushed> // 最近的推送（键是序号，插入顺序就是序号顺序），重连时补发
    keep: number // 缓存容量：最多留这么多条
    seq: number // 最后一条推送的序号
    tail: Pushed[] // 这次 send 里、最后一条 message 之后的 agent-core 事件（history 里还没有的部分）
    deliver(last: string | undefined, signal: AbortSignal): AsyncGenerator<Frame>
}

// 正在等用户决定的工具审批（给网页看的字段）。
export interface Approval {
    toolCallId: string
    toolName: string
}

// 等待中的审批：deny 是 agent-core 给的方法，调用即拒绝；resolve 解开 agent-core 的等待。
export interface PendingApproval extends Approval {
    deny(reason?: string): void
    resolve(): void
}

// 第一次连上时给网页的完整状态。
export interface Snapshot {
    history: Agent['history']
    ready: boolean
    run: number | null
    approvals: Approval[]
    tail: Pushed[]
}

// app 的形状写在这里：模组换函数时有类型提示，app 自己引用自己时也不用靠推断。
export interface App {
    config: Config
    agent: Agent | null
    http: Elysia
    run: number | null
    stream: Stream
    approvals: Map<string, PendingApproval>
    apply(config: Config): void
    approve(toolCallId: string, allow: boolean, reason?: string): boolean
    clearApprovals(): void
    ask(text: string): Promise<unknown>
    onEvent(event: Event): unknown
    push(event: Pushed): void
    snapshot(): Snapshot
    serve(port?: number, hostname?: string): Elysia
}

export const app: App = {
    config: read(),
    agent: null,
    http: new Elysia(),
    run: null,
    approvals: new Map(),
    stream: {
        epoch: Date.now().toString(36), // 启动标记
        listeners: new Set(),
        recent: new Map(),
        keep: 10000,
        seq: 0,
        tail: [],

        // 补发规则只在这里决定：「最后收到的编号」是这次启动发出的、且不超前，就从它之后逐条补发；
        // 否则（第一次连上、后端重启过、落后太多被挤出缓存）发 snapshot。发到最新后等 push 唤醒，逐条发新的。
        async *deliver(last: string | undefined, signal: AbortSignal): AsyncGenerator<Frame> {
            let wake = () => {}
            const listener = () => wake()
            signal.addEventListener('abort', listener)
            app.stream.listeners.add(listener)
            try {
                const [mark, number] = (last ?? '').split(':')
                const start = Number(number)
                let after =
                    mark === app.stream.epoch && Number.isInteger(start) && start <= app.stream.seq ? start : null
                while (!signal.aborted) {
                    // 编号是连续的，按序号直接取下一条；取不到说明落后太多、已被挤出缓存，改发 snapshot。
                    const next = after === null ? undefined : app.stream.recent.get(after + 1)
                    if (after === null || (after < app.stream.seq && !next)) {
                        after = app.stream.seq
                        yield {
                            id: `${app.stream.epoch}:${app.stream.seq}`,
                            event: 'snapshot',
                            data: app.snapshot(),
                        }
                    } else if (next) {
                        after += 1 // next 就是序号 after + 1 那条，键即序号
                        yield { id: `${app.stream.epoch}:${after}`, data: next }
                    } else {
                        await new Promise<void>(resolve => {
                            wake = resolve
                        })
                    }
                }
            } finally {
                app.stream.listeners.delete(listener) // 网页断开：不再唤醒它
            }
        },
    },

    apply(config: Config) {
        const options = { ...config.core } as CoreConfig
        // 有了实例之后只换配置，历史留着。
        if (app.agent) app.agent.config = options
        else if (options.model) {
            app.agent = Agent.create(options)
            app.push({ type: 'ready' })
        }
    },

    approve(toolCallId: string, allow: boolean, reason?: string) {
        const pending = app.approvals.get(toolCallId)
        if (!pending) return false
        app.approvals.delete(toolCallId)
        if (!allow) pending.deny(reason ?? '用户拒绝')
        pending.resolve()
        app.push({ type: 'approval-done', toolCallId, allowed: allow })
        return true
    },

    clearApprovals() {
        for (const [toolCallId, pending] of app.approvals) {
            pending.deny('已取消')
            pending.resolve()
            app.push({ type: 'approval-done', toolCallId, allowed: false })
        }
        app.approvals.clear()
    },

    async ask(text: string) {
        const agent = app.agent
        if (!agent) throw new Error('还没有选择模型，没有 agent')
        return agent.send(text, { onEvent: event => app.onEvent(event) })
    },

    onEvent(event: Event): unknown {
        app.stream.tail = event.type === 'message' ? [] : [...app.stream.tail, event] // 每写进一条 message，tail 从头开始
        if (event.type === 'tool-approve') {
            // 审批要等用户决定：先推给网页（deny 函数经 JSON 会丢），返回 Promise 让 agent-core 等。
            app.push({ type: 'tool-approve', toolCallId: event.toolCallId, toolName: event.toolName })
            return new Promise<void>(resolve => {
                app.approvals.set(event.toolCallId, {
                    toolCallId: event.toolCallId,
                    toolName: event.toolName,
                    deny: reason => event.deny(reason),
                    resolve,
                })
            })
        }
        app.push(event)
        return undefined
    },

    // 编号后存进缓存再通知所有连着的网页。
    push(event: Pushed) {
        app.stream.recent.set(++app.stream.seq, event)
        // Map 保持插入顺序、序号递增，超过容量删最旧的首键就行。
        if (app.stream.recent.size > app.stream.keep) {
            const oldest = app.stream.recent.keys().next().value
            if (oldest !== undefined) app.stream.recent.delete(oldest)
        }
        for (const listener of app.stream.listeners) listener()
    },

    // 第一次连上时给网页的完整状态：history、是否有 agent、正在跑的编号、等待中的审批，以及 tail。
    snapshot(): Snapshot {
        return {
            history: app.agent?.history ?? [],
            ready: app.agent !== null,
            run: app.run,
            approvals: [...app.approvals.values()].map(({ toolCallId, toolName }) => ({ toolCallId, toolName })),
            tail: app.stream.tail,
        }
    },

    // 模组加载完才挂路由：模组的 app.http.use() 中间件才拦得住基座的接口。
    serve(port = app.config.server.port, hostname = app.config.server.hostname) {
        app.apply(app.config)
        routes(app)
        return app.http.listen({ port, hostname, idleTimeout: 0 })
    },
}
