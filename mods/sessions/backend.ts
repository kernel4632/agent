/*
会话模组的后端：多会话 + 存盘 + 切换导航。

存盘：配置文件同级的 sessions/ 目录，每个会话一个 <id>.json：
    { id, title, pinned, hidden, createdAt, updatedAt, history }
hidden 三态：null（显示）、时间戳（到点显示）、'reply'（下次这个会话有 answer 就恢复显示）。

活 agent：每个会话一个 Agent（agents Map），currentId 是当前会话；app.agent 始终指向当前会话的
agent（/api/stop 直接用它）。切换会话 = 读文件、建/换 agent、推 sessions:switch 给所有网页。

写盘时机：agent-core 每条 message 事件就写一次（重启不丢）；一次 send 结束（成功或失败）再写一次，
成功时补标题（第一条用户消息前 30 字）、恢复「直到回复」的隐藏，然后推 sessions:list。
注意 answer 是基座在 api.ts 里直接推的、不经过 app.onEvent，所以「有 answer 恢复显示」做在 ask 的收尾里。

接口：
    GET    /api/sessions          { current, sessions }，按 updatedAt 倒序，不含 history
    POST   /api/sessions          新建空会话并切换，返回 { id }
    GET    /api/sessions/:id      完整会话（含 history，标签页悬停预览用）
    POST   /api/sessions/:id/use  切换到它
    PATCH  /api/sessions/:id      改 title / pinned / hidden
    DELETE /api/sessions/:id      删除；当前会话被删就切到最新一个，没有就新建
事件：sessions:switch { id, history, ready, run }、sessions:list { current }
*/

import { Agent, type Config as CoreConfig, type Message } from '@kernel4632/agent-core'
import { app } from 'backend'
import { path as configPath } from 'backend/config'
import { t } from 'elysia'
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// 一个会话的存盘记录。
interface Session {
    id: string
    title: string
    pinned: boolean
    hidden: number | 'reply' | null
    createdAt: number
    updatedAt: number
    history: Message[]
}

const dir = join(dirname(configPath), 'sessions')
mkdirSync(dir, { recursive: true })

const file = (id: string) => join(dir, `${id}.json`)

function load(id: string): Session {
    return JSON.parse(readFileSync(file(id), 'utf8'))
}

function save(session: Session) {
    writeFileSync(file(session.id), JSON.stringify(session, null, 2))
}

// 全部会话，按 updatedAt 倒序。
function all(): Session[] {
    return readdirSync(dir)
        .filter(name => name.endsWith('.json'))
        .map(name => load(name.slice(0, -'.json'.length)))
        .sort((a, b) => b.updatedAt - a.updatedAt)
}

// 列表和事件里给的会话信息（不含 history）。
function meta(session: Session) {
    const { id, title, pinned, hidden, createdAt, updatedAt } = session
    return { id, title, pinned, hidden, createdAt, updatedAt }
}

// 活 agent：每个会话一个；currentId 是当前会话。
const agents = new Map<string, Agent>()
let currentId = ''

// 标题：第一条用户消息的前 30 字。
function titleOf(history: Message[]) {
    const content = history.find(message => message.role === 'user')?.content
    if (typeof content === 'string') return content.slice(0, 30)
    if (!Array.isArray(content)) return ''
    return content
        .flatMap(part => (part.type === 'text' ? [part.text] : []))
        .join(' ')
        .slice(0, 30)
}

// 把一个 agent 的 history 写回它的会话文件；send 结束时调用，done 表示这次 send 成功了。
function persist(agent: Agent, done: boolean) {
    if (!existsSync(file(agent.id))) return // 基座建的空 agent（不属于任何会话），不存
    const session = load(agent.id)
    session.history = agent.history
    if (!session.title) session.title = titleOf(agent.history)
    if (done && session.hidden === 'reply') session.hidden = null
    session.updatedAt = Date.now()
    save(session)
    app.push({ type: 'sessions:list', current: currentId })
}

// 切换到会话 id：读文件、建/换 agent、app.agent 指向它，推 sessions:switch 给所有网页。
function use(id: string) {
    const session = load(id)
    // 切走时停掉旧会话还在跑的那次 send，免得它的流事件灌进新会话的界面。
    if (app.agent && app.agent.id !== id) void app.agent.stop()
    currentId = id
    const options = app.options(app.config)
    let agent = agents.get(id)
    if (options.model) {
        // 有了实例只换配置，history 留着；没有就带着存盘的历史创建。
        if (agent) agent.config = options as CoreConfig
        else {
            agent = Agent.create({ ...options, id, history: session.history } as Parameters<typeof Agent.create>[0])
            agents.set(id, agent)
        }
        agent.tools = app.tools
        app.agent = agent
    } else {
        app.agent = null
    }
    app.push({ type: 'sessions:switch', id, history: session.history, ready: app.agent !== null, run: null })
    return session
}

function create(): Session {
    const now = Date.now()
    const session: Session = {
        id: crypto.randomUUID(),
        title: '',
        pinned: false,
        hidden: null,
        createdAt: now,
        updatedAt: now,
        history: [],
    }
    save(session)
    return session
}

// 正在跑的那次 send 的 agent：onEvent 按它认会话，用户切走了也写回正在跑的那个。
let running: Agent | null = null

// 包住 apply：当前会话的 agent 用 app.options 的参数 + 存盘的历史创建；配置变了只换 config，history 留着。
const apply = app.apply
app.apply = config => {
    // 还没有当前会话：有存盘就回到最近的一个（重启不丢对话），没有才走基座的逻辑。
    if (!currentId) currentId = all()[0]?.id ?? ''
    if (!currentId) return apply(config)
    const options = app.options(config)
    if (app.agent) app.agent.config = options as CoreConfig
    else if (options.model) {
        const session = load(currentId)
        app.agent = Agent.create({
            ...options,
            id: currentId,
            history: session.history,
        } as Parameters<typeof Agent.create>[0])
        app.push({ type: 'ready' })
    }
}

// 包住 ask：send 完（成功或失败）把 history 写回文件；成功时补标题、恢复「直到回复」的隐藏。
const ask = app.ask
app.ask = async text => {
    running = app.agent
    let done = false
    try {
        const answer = await ask(text)
        done = true
        return answer
    } finally {
        if (running) persist(running, done)
    }
}

// 包住 onEvent：每条 message 就写盘（重启不丢）。
const onEvent = app.onEvent
app.onEvent = event => {
    const result = onEvent(event)
    if (event.type === 'message' && running && existsSync(file(running.id))) {
        const session = load(running.id)
        session.history = running.history
        session.updatedAt = Date.now()
        save(session)
    }
    return result
}

app.http.get('/api/sessions', () => ({ current: currentId, sessions: all().map(meta) }))

app.http.post('/api/sessions', () => {
    const session = create()
    use(session.id)
    app.push({ type: 'sessions:list', current: currentId })
    return { id: session.id }
})

app.http.get('/api/sessions/:id', ({ params, status }) =>
    existsSync(file(params.id)) ? load(params.id) : status(404, { error: '没有这个会话' }),
)

app.http.post('/api/sessions/:id/use', ({ params, status }) => {
    if (!existsSync(file(params.id))) return status(404, { error: '没有这个会话' })
    use(params.id)
    return { ok: true }
})

app.http.patch(
    '/api/sessions/:id',
    ({ params, body, status }) => {
        if (!existsSync(file(params.id))) return status(404, { error: '没有这个会话' })
        const session = load(params.id)
        if (body.title !== undefined) session.title = body.title
        if (body.pinned !== undefined) session.pinned = body.pinned
        if (body.hidden !== undefined) session.hidden = body.hidden
        session.updatedAt = Date.now()
        save(session)
        app.push({ type: 'sessions:list', current: currentId })
        return meta(session)
    },
    {
        body: t.Object({
            title: t.Optional(t.String()),
            pinned: t.Optional(t.Boolean()),
            hidden: t.Optional(t.Union([t.Null(), t.Number(), t.Literal('reply')])),
        }),
    },
)

app.http.delete('/api/sessions/:id', ({ params, status }) => {
    if (!existsSync(file(params.id))) return status(404, { error: '没有这个会话' })
    unlinkSync(file(params.id))
    agents.delete(params.id)
    app.push({ type: 'sessions:list', current: currentId })
    // 当前会话被删：切到最新的一个，没有就新建。
    if (params.id === currentId) return { id: use(all()[0]?.id ?? create().id).id }
    return { ok: true }
})
