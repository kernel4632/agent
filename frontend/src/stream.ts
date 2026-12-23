/*
和后端的推送（SSE）连接：全前端只有这里知道 /api/events 的格式（编号和缓存规则见 backend/app.ts）。
底层 SSE 客户端在 ./sse（fetch + ReadableStream，浏览器和 Bun 都能跑），这里只管「事件 → chat 状态」。

- 第一次打开：收一条 snapshot 整份替换（history、有没有 agent、正在跑的编号、等待中的审批），
  再把 tail（这次 send 里最后一条 message 之后的 agent-core 事件）重放一遍，写到一半的回复就回来了；
- 之后只收增量，每条都过 chat.receive；
- 连接一断 ./sse 自动过一秒带上编号重连，后端只补发漏掉的事件；
- 后端重启过或漏得太多时，后端改发 snapshot，网页照样整份替换。

用法：frontend/src/main.ts 挂载后调一次 connect()；终端 TUI（cli/tui/）传后端地址 connect('http://127.0.0.1:端口')。
*/

import { chat } from './app'
import { subscribe } from './sse'

export function connect(base = '') {
    subscribe(base, msg => {
        // snapshot：整份替换状态，再重放 tail。
        if (msg.event === 'snapshot') {
            const { history, ready, run, approvals, tail } = JSON.parse(msg.data)
            Object.assign(chat, {
                history,
                ready,
                run,
                approvals,
                draft: '',
                reasoning: '',
                tools: [],
                compact: null,
                retry: null,
                warnings: [],
                answer: null,
                error: null,
            })
            for (const item of tail) chat.receive(item)
            return
        }
        // 增量：每条都过 chat.receive。
        chat.receive(JSON.parse(msg.data))
    })
}
