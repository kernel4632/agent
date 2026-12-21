/*
工具审批模组：工具调用前，让用户在网页上允许 / 拒绝，答应了工具才跑。

agent-core 的审批语义（dist/agent-core.js）：
- 每个工具调用会发一个 tool-approve 事件 { toolCallId, toolName, deny(reason) } 给 onEvent，
  并且 **await onEvent 返回的 promise**（an()：await onEvent 的返回值，和 abort 信号 race）。
- deny(reason) 把原因同步写进 agent-core 内部的表；事件 promise 结束后，表里的工具调用
  跳过执行，结果记为 execution-denied 带上原因；表外的照常跑。
所以本模组对 tool-approve 返回一个 promise，agent-core 的循环就停在这里等用户：
用户点允许 → 直接 resolve（表是空的，工具照跑）；
用户点拒绝 → 先 deny(reason) 记原因，再 resolve（工具跳过，原因进下一轮提示词）。

本模组做的事：
- 包住 app.onEvent：tool-call 记下参数（按 toolCallId，给网页做参数预览）；
  tool-approve 登记 pending 并推 approve:request（带参数）。approve:request / approve:resolved
  都走原来的链，进 tail，网页刷新后能从 snapshot 重放出来。
- POST /api/approve { toolCallId, allow, reason? }：处理完推 approve:resolved，所有页面同步去掉卡片。
- 残留清理：回复结束（包住 app.ask）或所有网页断开满 3 秒（包住 app.stream.deliver；
  前端重连只要 1 秒，3 秒还没连回来就当真的没人了）时，把剩下的 pending 全部拒绝，
  不让 run 永远等一个不会来的审批。
*/

import { app } from 'backend'
import { t } from 'elysia'

// 一条等用户决定的审批：deny 把拒绝原因记进 agent-core，resolve 放行它等待的循环。
interface Pending {
    toolName: string
    deny: (reason?: string) => void
    resolve: () => void
}

const pending = new Map<string, Pending>() // toolCallId → 等决定的审批
const inputs = new Map<string, unknown>() // toolCallId → tool-call 事件里的参数，给网页做预览

const onEvent = app.onEvent

// 合成事件也走原来的链：基座会把它放进 tail 并推给网页，刷新后能从 snapshot 重放。
const emit = (event: Record<string, unknown>) => onEvent(event as any)

app.onEvent = event => {
    if (event.type === 'tool-call') inputs.set(event.call.toolCallId, event.call.input)
    if (event.type === 'tool-approve') {
        // agent-core 等着这个 promise：用户决定之前，工具不跑。
        const gate = new Promise<void>(resolve => {
            pending.set(event.toolCallId, { toolName: event.toolName, deny: event.deny, resolve })
        })
        emit({
            type: 'approve:request',
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            input: inputs.get(event.toolCallId),
        })
        return gate
    }
    return onEvent(event)
}

// 没人可问了：剩下的全部拒绝，让 run 继续（工具结果变成 execution-denied）。
function denyAll(reason: string) {
    for (const [toolCallId, entry] of pending) {
        entry.deny(reason)
        entry.resolve()
        emit({ type: 'approve:resolved', toolCallId, allow: false })
    }
    pending.clear()
}

// 回复结束（answer 或 error 都算）：清掉残留的审批和参数记录，迎接下一次 run。
const ask = app.ask
app.ask = text =>
    ask(text).finally(() => {
        inputs.clear()
        denyAll('本次回复已结束，无人审批')
    })

app.http.post(
    '/api/approve',
    ({ body, status }) => {
        const entry = pending.get(body.toolCallId)
        if (!entry) return status(404, { error: '没有这条审批，或它已经处理过了' })
        pending.delete(body.toolCallId)
        if (!body.allow) entry.deny(body.reason) // 拒绝：原因记进 agent-core；允许：不调 deny，工具照跑
        entry.resolve() // 放行 agent-core 等待的循环
        emit({ type: 'approve:resolved', toolCallId: body.toolCallId, allow: body.allow })
        return { ok: true }
    },
    { body: t.Object({ toolCallId: t.String(), allow: t.Boolean(), reason: t.Optional(t.String()) }) },
)

// 网页断开：前端重连只要 1 秒；断开后 3 秒还没有任何网页连着，就当真的没人了，拒绝残留审批。
// 有新连接进来就取消倒计时。
const GRACE = 3000
let grace: ReturnType<typeof setTimeout> | null = null

const deliver = app.stream.deliver
app.stream.deliver = function (last: string | undefined, signal: AbortSignal) {
    if (grace) {
        clearTimeout(grace)
        grace = null
    }
    const gen = deliver.call(app.stream, last, signal)
    signal.addEventListener(
        'abort',
        () =>
            setTimeout(() => {
                // 走到这时，断开那条连接的唤醒函数已被 deliver 的 finally 删掉；集合空 = 一个网页都不剩。
                if (app.stream.listeners.size === 0 && !grace) {
                    grace = setTimeout(() => {
                        grace = null
                        if (app.stream.listeners.size === 0) denyAll('网页已断开，无人审批')
                    }, GRACE)
                }
            }, 0),
        { once: true },
    )
    return gen
}
