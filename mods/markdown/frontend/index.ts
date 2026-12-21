/*
markdown 渲染模组的注入入口：
- ui.message：每条消息交给 Message.vue 渲染（用户气泡 + 助手 markdown，见 Message.vue 文件头）；
- 包住 chat.receive：reasoning-delta 攒进 reasoning（状态在 reasoning.ts），思考结束时记时长。

    import { ui, chat } from 'frontend'   // 基座导出的槽位和聊天状态，模组直接改
*/

import { chat, ui } from 'frontend'
import 'katex/dist/katex.min.css' // katex 公式的样式
import Message from './Message.vue'
import { reasoning, resetReasoning } from './reasoning'

ui.message.push(Message)

// 每条推送都经过 chat.receive（和 settings 模组同套路）：这里只攒思维链，事件原样交给下一层。
const receive = chat.receive
chat.receive = event => {
    if (event.type === 'send')
        resetReasoning() // 新一轮 send：思考从零开始攒
    else if (event.type === 'reasoning-delta' && !event.compact) {
        reasoning.text += event.text // 思考文字一条条来，接着攒
        reasoning.startedAt ??= Date.now()
    } else if ((event.type === 'text-start' || event.type === 'message') && reasoning.startedAt !== null) {
        // 思考结束、正文开始（或消息落定）：记时长。一轮多次思考时只记第一次的。
        reasoning.seconds ??= (Date.now() - reasoning.startedAt) / 1000
    }
    return receive(event)
}
