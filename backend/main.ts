/*
后端：用 Elysia 把 agent-core 包成一个单会话的网页服务。agent-core 发什么就原样推给网页，后端不加工。
app 是普通对象，字段都可以直接读写：
    app.config     整份 config.json（读写见 config.ts）
    app.agent      agent-core 实例，就是这一个会话；还没有模型时是 null，有了模型才创建
    app.tools      给模型用的工具，直接 push
    app.http       Elysia 实例，直接 app.http.get('/api/xxx', ...) 加接口
    app.run        正在跑的那次 send 的编号；没在跑是 null
    app.options    把一份配置变成交给 agent-core 的参数（默认就是 config.core）。模组包住它，加自己的覆盖（比如选中的模型）
    app.apply      让一份配置生效：按 app.options 的结果创建或更新 agent
    app.ask        发一条消息（就是 agent.send）
    app.onEvent    agent-core 的每个事件先经过这里，再推给网页；模组包住它拦截
    app.push       推一条事件给所有网页；模组也用它推自己的事件（名字带上模组名，比如 settings:config）

推给网页的事件：agent-core 的事件原样转发，外加 send() 这次调用本身的开始和结束：
    { type: 'send', run, text }                         调用了 agent.send
    { type: 'answer', run, answer }                     send 返回了，answer 是 agent-core 原样的返回值
    { type: 'error', run, error }                       send 抛错了，error 是 agent-core 的错误（kind、message……）
    { type: 'ready' }                                   有了模型，agent 创建好了

推送只有一条 GET /api/events。每条推送带编号「启动标记:序号」，后端留住最近的事件：
- 重连时网页带上最后收到的编号（?last=），后端只补发之后的事件；
- 第一次打开、后端重启过（启动标记变了）、或漏得太多已经不在缓存里，才发一条 snapshot：
  agent-core 的 history、是否有 agent、正在跑的编号、配置，以及 tail（这次 send 里最后一条 message 之后的 agent-core 事件，history 里还没有的部分）。
  网页把 tail 按顺序重放一遍，正在写出的回复就回来了。

    import { app } from 'backend'
    app.serve()
*/

import { Agent, type Config as CoreConfig, type Event, type Tool } from '@kernel4632/agent-core'
import { Elysia, sse, t } from 'elysia'
import { join, resolve, sep } from 'node:path'
import { read, type Config } from './config'

export type { CoreConfig }

// 交给 agent-core 的参数：和它的 Config 一样，只是还没有模型时 model 可以不填。
export type Options = Omit<CoreConfig, 'model'> & { model?: CoreConfig['model'] }

// 推给网页的一条事件：agent-core 的事件，或本项目、模组自己的事件。
export type Pushed = Event | { type: string, [key: string]: unknown }

const listeners = new Set<() => void>()
const epoch = Date.now().toString(36)                     // 启动标记：后端重启后变，网页据此知道缓存里的旧事件没了
const recent: { seq: number, event: unknown }[] = []      // 最近的推送，重连时补发
const keep = 10000
let seq = 0
let runs = 0
let tail: Pushed[] = []                                   // 这次 send 里、最后一条 message 之后的 agent-core 事件（history 里还没有的部分）

// app 的形状写在这里：模组换函数时有类型提示，app 自己引用自己时也不用靠推断。
export interface App {
    config: Config
    agent: Agent | null
    tools: Tool[]
    http: Elysia
    run: number | null
    options(config: Config): Options
    apply(config: Config): void
    ask(text: string): Promise<unknown>
    onEvent(event: Event): unknown
    push(event: Pushed): void
    serve(port?: number, hostname?: string): Elysia
}

export const app: App = {
    config: read(),
    agent: null,
    tools: [],
    http: new Elysia(),
    run: null,

    options(config: Config): Options {
        return { ...config.core }
    },

    apply(config: Config) {
        const options = app.options(config)
        // 有了实例之后只换配置，历史留着。
        if (app.agent) app.agent.config = options as CoreConfig
        else if (options.model) {
            app.agent = Agent.create(options as CoreConfig)
            app.push({ type: 'ready' })
        }
    },

    async ask(text: string) {
        const agent = app.agent
        if (!agent) throw new Error('还没有选择模型，没有 agent')
        agent.tools = app.tools
        return agent.send(text, { onEvent: event => app.onEvent(event) })
    },

    onEvent(event: Event): unknown {
        tail = event.type === 'message' ? [] : [...tail, event]
        app.push(event)
        return undefined
    },

    // 编号后存进缓存再通知所有连着的网页。
    push(event: Pushed) {
        recent.push({ seq: ++seq, event })
        if (recent.length > keep) recent.shift()
        for (const listener of listeners) listener()
    },

    serve(port = app.config.server.port, hostname = app.config.server.hostname) {
        app.apply(app.config)
        return app.http.listen({ port, hostname, idleTimeout: 0 })
    },
}

const snapshot = () => ({ history: app.agent?.history ?? [], ready: app.agent !== null, run: app.run, config: app.config, tail })

// 「最后收到的编号」是这次启动发出的、且不超前，就从它之后补发；否则（第一次、重启过）返回 null，改发 snapshot。
function resume(last: string | undefined) {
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
        let after = resume(query.last)
        while (!request.signal.aborted) {
            // 编号是连续的，按位置直接取下一条；取不到说明落后太多、已被挤出缓存，改发 snapshot。
            const next = after === null ? undefined : recent[after + 1 - (recent[0]?.seq ?? 0)]
            if (after === null || (after < seq && !next)) {
                after = seq
                yield sse({ id: `${epoch}:${seq}`, event: 'snapshot', data: snapshot() })
            } else if (next) {
                after = next.seq
                yield sse({ id: `${epoch}:${next.seq}`, data: next.event })
            } else await new Promise<void>(resolve => { wake = resolve })
        }
    } finally {
        listeners.delete(listener)
    }
}, { query: t.Object({ last: t.Optional(t.String()) }) })

// 同一实例一次只跑一件事：agent-core 会先停掉上一次，所以每次 send 带编号，网页按编号认结束。
app.http.post('/api/send', ({ body, status }) => {
    const run = ++runs
    app.run = run
    tail = []
    app.push({ type: 'send', run, text: body.text })
    const end = (event: { type: string, [key: string]: unknown }) => {
        if (app.run === run) {
            app.run = null
            tail = []
        }
        app.push({ run, ...event })
    }
    app.ask(body.text).then(
        answer => end({ type: 'answer', answer }),
        error => {
            // agent-core 的错误带 kind；没有 kind 的是本项目或模组的代码出错，同时打到后端日志。
            if (!error?.kind) console.error('[send]', error)
            end({ type: 'error', error: { ...error, message: error?.message ?? String(error) } })
        },
    )
    return status(202, { run })
}, { body: t.Object({ text: t.String() }) })

app.http.post('/api/stop', () => app.agent?.stop())

// 其余路径给构建好的前端页面（bun start 先构建；dev 模式网页由 Vite 提供，这里用不到）。找不到的文件回首页。
const dist = resolve(import.meta.dir, '../frontend/dist')
app.http.get('/*', async ({ path, status }) => {
    const target = resolve(dist, `.${path}`)
    const file = Bun.file(target)
    if (target.startsWith(dist + sep) && await file.exists()) return file
    const index = Bun.file(join(dist, 'index.html'))
    return await index.exists() ? index : status(404, '前端还没构建：先运行 bun start')
})
