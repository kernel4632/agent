/*
网页接口：四个，由 backend/app.ts 的 serve() 在模组加载完后挂上（routes(app)）。

    GET  /api/events   推送（SSE）。每条带编号「启动标记:序号」；第一次连上发一条 snapshot（app.snapshot()，完整状态），
                       带 ?last=编号 重连时只补发它之后漏掉的事件；后端重启过或漏得太多改发 snapshot。
    POST /api/send     { text } 调用 agent.send，马上返回 { run }；agent-core 的事件和这次调用的开始结束都从推送里来。
    POST /api/stop     调用 agent.stop()，原样返回它的结果。
    GET  /*            前端页面：返回 frontend/dist 里的文件，找不到的回首页。

    import { routes } from './api'
    routes(app)                                            // app.serve() 里调用
*/

import { sse, t } from 'elysia'
import { join, resolve, sep } from 'node:path'
import { type App } from './app'

let runs = 0 // send 的编号：每次调用加一

export function routes(app: App) {
    // 「最后收到的编号」是这次启动发出的、且不超前，就从它之后补发；否则（第一次、重启过）返回 null，改发 snapshot。
    const resume = (last: string | undefined) => {
        const [mark, number] = (last ?? '').split(':')
        const after = Number(number)
        return mark === app.stream.epoch && Number.isInteger(after) && after <= app.stream.seq ? after : null
    }

    // 推送：连上的网页先收 snapshot 或补发，之后每条新推送唤醒一次，把编号之后的事件发下去。
    app.http.get(
        '/api/events',
        async function* ({ request, query }) {
            let wake = () => {}
            const listener = () => wake()
            request.signal.addEventListener('abort', listener)
            app.stream.listeners.add(listener)
            try {
                let after = resume(query.last)
                while (!request.signal.aborted) {
                    // 编号是连续的，按位置直接取下一条；取不到说明落后太多、已被挤出缓存，改发 snapshot。
                    const base = app.stream.recent[0]?.seq ?? 0 // 缓存里最早那条的序号；缓存空（还没推过事件）时是 0
                    const next = after === null ? undefined : app.stream.recent[after + 1 - base]
                    if (after === null || (after < app.stream.seq && !next)) {
                        after = app.stream.seq
                        yield sse({
                            id: `${app.stream.epoch}:${app.stream.seq}`,
                            event: 'snapshot',
                            data: app.snapshot(),
                        })
                    } else if (next) {
                        after = next.seq
                        yield sse({ id: `${app.stream.epoch}:${next.seq}`, data: next.event })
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
        { query: t.Object({ last: t.Optional(t.String()) }) },
    )

    // 同一实例一次只跑一件事：agent-core 会先停掉上一次，所以每次 send 带编号，网页按编号认结束。
    app.http.post(
        '/api/send',
        ({ body, status }) => {
            const run = ++runs
            app.run = run
            app.stream.tail = []
            app.push({ type: 'send', run, text: body.text })
            const end = (event: { type: string; [key: string]: unknown }) => {
                if (app.run === run) {
                    // 还是最新一次 send 才清状态，免得挤掉后来者
                    app.run = null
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

    app.http.post('/api/stop', () => app.agent?.stop())

    // 其余路径给构建好的前端页面（bun start 先构建；dev 模式网页由 Vite 提供，这里用不到）。找不到的文件回首页。
    const dist = resolve(import.meta.dir, '../frontend/dist')
    app.http.get('/*', async ({ path, status }) => {
        const target = resolve(dist, `.${path}`)
        const file = Bun.file(target)
        if (target.startsWith(dist + sep) && (await file.exists())) return file
        const index = Bun.file(join(dist, 'index.html'))
        return (await index.exists()) ? index : status(404, '前端还没构建：先运行 bun start')
    })
}
