/*
后端：用 Elysia 把 agent-core 包成一个单会话的网页服务。
app 是普通对象，字段都可以直接读写：
    app.config     整份 config.json（读写见 config.ts）
    app.agent      agent-core 实例，就是这一个会话；还没有模型时是 null，有了模型才创建
    app.tools      给模型用的工具，直接 push
    app.http       Elysia 实例，直接 app.http.get('/api/xxx', ...) 加接口
    app.options    把一份配置变成交给 agent-core 的参数（默认就是 config.core）。模组包住它，加自己的覆盖（比如选中的模型）
    app.apply      让一份配置生效：按 app.options 的结果创建或更新 agent
    app.configure  整份换掉配置：写回 config.json、生效、推给网页
    app.model      现在用的模型名；没有模型是空字符串，网页据此禁用发送
    app.ask        发一条消息
    app.onEvent    agent-core 的每个事件先经过这里，再推给网页

推送只有一条 GET /api/events。每条推送带编号「启动标记:序号」，后端留住最近的事件：
- 重连时网页带上最后收到的编号（?last=），后端只补发之后的事件；
- 第一次打开、后端重启过（启动标记变了）、或漏得太多已经不在缓存里，才发一条 snapshot（历史、是否在回复、正在写出的回复、配置、模型名）。

    import { app } from 'backend'
    app.serve()
*/

import { Agent, type Config as CoreConfig, type Event, type Tool } from '@kernel4632/agent-core'
import { Elysia, sse, t } from 'elysia'
import { join, resolve, sep } from 'node:path'
import { read, write, type Config } from './config'
import { draft } from './draft'

export type { CoreConfig }

// 交给 agent-core 的参数：和它的 Config 一样，只是还没有模型时 model 可以不填。
export type Options = Omit<CoreConfig, 'model'> & { model?: CoreConfig['model'] }

const listeners = new Set<() => void>()
const epoch = Date.now().toString(36)                     // 启动标记：后端重启后变，网页据此知道缓存里的旧事件没了
const recent: { seq: number, event: unknown }[] = []      // 最近的推送，重连时补发
const keep = 10000
let seq = 0

// 编号后存进缓存再通知所有连着的网页；顺手记下正在写出的回复，第一次打开时放进 snapshot。
function push(event: any) {
    app.draft = draft(app.draft, event)
    recent.push({ seq: ++seq, event })
    if (recent.length > keep) recent.shift()
    for (const listener of listeners) listener()
}

// app 的形状写在这里：模组换函数时有类型提示，app 自己引用自己时也不用靠推断。
export interface App {
    config: Config
    agent: Agent | null
    tools: Tool[]
    http: Elysia
    running: boolean
    draft: string
    options(config: Config): Options
    apply(config: Config): void
    configure(next: Config): void
    model(): string
    onEvent(event: Event): unknown
    ask(text: string): Promise<unknown>
    serve(port?: number): Elysia
}

export const app: App = {
    config: read(),
    agent: null,
    tools: [],
    http: new Elysia(),
    running: false,
    draft: '',

    options(config: Config): Options {
        return { ...config.core }
    },

    apply(config: Config) {
        const options = app.options(config)
        // 有了实例之后只换配置，历史留着；模型被清空时 model() 变成空，网页禁用发送，不会真的去问模型。
        if (app.agent) app.agent.config = options as CoreConfig
        else if (options.model) app.agent = Agent.create(options as CoreConfig)
    },

    configure(next: Config) {
        write(next)
        app.config = next
        app.apply(next)
        push({ type: 'config', config: next, model: app.model() })
    },

    // 模型名可以是字符串，也可以是 AI SDK 模型实例（取它的 modelId）。
    model(): string {
        const model = app.agent?.config.model
        return typeof model === 'string' ? model : (model as { modelId?: string } | undefined)?.modelId ?? ''
    },

    onEvent(event: Event): unknown {
        push(event)
        return undefined
    },

    async ask(text: string) {
        const agent = app.agent!
        agent.tools = app.tools
        return agent.send(text, { onEvent: event => app.onEvent(event) })
    },

    serve(port = app.config.server.port) {
        app.apply(app.config)
        return app.http.listen({ port, hostname: '127.0.0.1', idleTimeout: 0 })
    },
}

const snapshot = () => ({ history: app.agent?.history ?? [], running: app.running, draft: app.draft, config: app.config, model: app.model() })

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

app.http.post('/api/send', ({ body, status }) => {
    if (app.running) return status(409, { error: '正在回复，先停止再发' })
    if (!app.model()) return status(400, { error: '还没有选择模型' })
    app.running = true
    push({ type: 'running', running: true })
    // 模型出错 agent-core 已经写进历史并推给网页；用户点停止是正常结束。其余是代码出错，打到后端日志。
    app.ask(body.text)
        .catch(error => { if (error?.kind !== 'aborted') console.error('[send]', error) })
        .finally(() => {
            app.running = false
            push({ type: 'running', running: false })
        })
    return status(202, { ok: true })
}, { body: t.Object({ text: t.String({ minLength: 1 }) }) })

app.http.post('/api/stop', () => app.agent?.stop() ?? { stopped: true, wasRunning: false })

// 其余路径给构建好的前端页面（bun start 先构建；dev 模式网页由 Vite 提供，这里用不到）。找不到的文件回首页。
const dist = resolve(import.meta.dir, '../frontend/dist')
app.http.get('/*', async ({ path, status }) => {
    const target = resolve(dist, `.${path}`)
    const file = Bun.file(target)
    if (target.startsWith(dist + sep) && await file.exists()) return file
    const index = Bun.file(join(dist, 'index.html'))
    return await index.exists() ? index : status(404, '前端还没构建：先运行 bun start')
})
