/*
usage 模组前端入口：注入两个组件，包住 chat.receive 把这次 run 的用量记进 usage。

- ui.messageFooter：StatsLine，消息下方的统计行（步数 · tok/s · 上下文占比），组件自己决定显不显示；
- ui.compose：Ring，输入岛底行的上下文圆环，悬停看 token 详情。

事件怎么变成统计（都来自 agent-core 原样推送，见 backend/app.ts）：
- 'send'：新一轮开始，usage 清零；
- 'request-end'：模型请求完一次，步数 +1，token 和耗时累加；
- 'before-ask'：问模型前算好了上下文，记下最新占比和压缩阈值。
*/
import { chat, ui } from 'frontend'
import { resetUsage, usage } from './usage'
import Ring from './Ring.vue'
import StatsLine from './StatsLine.vue'

ui.messageFooter.push(StatsLine) // 每条消息下方的统计行
ui.compose.push(Ring) // 输入岛底行的上下文圆环

// 包住 chat.receive：先记自己的账，再把事件交给基座原来的处理。
const receive = chat.receive
chat.receive = event => {
    if (event.type === 'send') resetUsage()
    else if (event.type === 'request-end') {
        usage.steps += 1 // 请求完一次算一步
        usage.input += event.usage.inputTokens
        usage.output += event.usage.outputTokens
        usage.cacheRead += event.usage.cacheReadTokens
        usage.cacheWrite += event.usage.cacheWriteTokens
        usage.elapsed += event.request.duration // 毫秒
    } else if (event.type === 'before-ask') {
        usage.ratio = event.ratio // 上下文占比（0~1）
        usage.threshold = event.compactThreshold // 压缩阈值的 token 数
    }
    return receive(event)
}
