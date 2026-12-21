/*
和后端的推送（SSE）连接：全前端只有这里知道 /api/events 的格式（编号和缓存规则见 backend/app.ts）。

- 第一次打开：收一条 snapshot 整份替换（history、有没有 agent、正在跑的编号、配置），
  再把 tail（history 里还没有的最后一条 message 之后的 agent-core 事件）重放一遍，写到一半的回复就回来了；
- 之后只收增量；每条推送带编号「启动标记:序号」，记下最后一个；
- 连接一断就关掉它，过一秒带上编号重连（只有这一条重连路径），后端只补发漏掉的事件；
- 后端重启过或漏得太多时，后端改发 snapshot，网页照样整份替换。

用法：frontend/src/main.ts 挂载后调一次 connect()。
*/

import { chat, replaceConfig } from './app'

let last = '' // 最后收到的编号；空 = 还没连上过

export function connect() {
    const source = new EventSource(`/api/events${last ? `?last=${encodeURIComponent(last)}` : ''}`)
    // snapshot：整份替换状态，再重放 tail。
    source.addEventListener('snapshot', event => {
        last = (event as MessageEvent).lastEventId
        const { history, ready, run, config: next, tail } = JSON.parse((event as MessageEvent).data)
        Object.assign(chat, { history, ready, run, draft: '', error: null })
        replaceConfig(next)
        for (const item of tail) chat.receive(item)
    })
    // 增量：每条都过 chat.receive。
    source.onmessage = event => {
        last = event.lastEventId
        chat.receive(JSON.parse(event.data))
    }
    // 断了就关掉，过一秒带上编号重连。
    source.onerror = () => {
        source.close()
        setTimeout(connect, 1000)
    }
}
