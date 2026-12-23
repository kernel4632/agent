/*
网页接口：五个，由 backend/app.ts 的 serve() 在模组加载完后挂上（routes(app)）。

    GET  /api/events   推送（SSE）。每条带编号「启动标记:序号」；补发规则（snapshot 还是逐条补发）只在 app.stream.deliver 决定，
                       重连编号走标准 Last-Event-ID 请求头。
    POST /api/send     { text } 调用 agent.send，马上返回 { run }；agent-core 的事件和这次调用的开始结束都从推送里来。
    POST /api/stop     调用 agent.stop()，原样返回它的结果。
    POST /api/approve  { toolCallId, allow, reason? } 对等待中的工具审批做决定。
    GET  /*            前端页面：返回 frontend/dist 里的文件，找不到的回首页。

    import { routes } from './api'
    routes(app)                                            // app.serve() 里调用
*/

import { sse, t } from 'elysia'
import { join, resolve, sep } from 'node:path'
import { type App } from './app'

let runs = 0 // send 的编号：每次调用加一

export function routes(app: App) {
    // 推送：连上的网页先收 snapshot 或补发（规则只在 app.stream.deliver），之后每条新推送唤醒它一次。
    app.http.get('/api/events', async function* ({ request }) {
        const last = request.headers.get('last-event-id') ?? undefined
        for await (const frame of app.stream.deliver(last, request.signal)) yield sse(frame)
    })

    // 同一实例一次只跑一件事：agent-core 会先停掉上一次，所以每次 send 带编号，网页按编号认结束。
    app.http.post(
        '/api/send',
        ({ body, status }) => {
            const run = ++runs
            app.run = run
            app.clearApprovals()
            app.stream.tail = []
            app.push({ type: 'send', run, text: body.text })
            const end = (event: { type: string; [key: string]: unknown }) => {
                if (app.run === run) {
                    // 还是最新一次 send 才清状态，免得挤掉后来者
                    app.run = null
                    app.clearApprovals()
                    app.stream.tail = []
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
        },
        { body: t.Object({ text: t.String() }) },
    )

    app.http.post('/api/stop', () => {
        app.clearApprovals()
        return app.agent?.stop()
    })

    app.http.post(
        '/api/approve',
        ({ body, status }) =>
            app.approve(body.toolCallId, body.allow, body.reason)
                ? { ok: true }
                : status(404, { error: '没有等待审批的工具' }),
        { body: t.Object({ toolCallId: t.String(), allow: t.Boolean(), reason: t.Optional(t.String()) }) },
    )

    // 其余路径给构建好的前端页面（bun start 先构建；dev 模式网页由 Vite 提供，这里用不到）。找不到的文件回首页。
    const dist = resolve(import.meta.dir, '../frontend/dist')
    app.http.get('/*', async ({ path, status }) => {
        const target = resolve(dist, `.${path}`) // 把请求路径拼成 dist 下的文件路径
        const file = Bun.file(target)
        if (target.startsWith(dist + sep) && (await file.exists())) return file // 没逃出 dist 且文件在，直接给
        const index = Bun.file(join(dist, 'index.html')) // 单页应用：别的一律回首页，让前端自己路由
        return (await index.exists()) ? index : status(404, '前端还没构建：先运行 bun start')
    })
}
