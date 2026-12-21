/*
当前这次运行的思维链状态：index.ts 包住 chat.receive 往里写，Message.vue 读它渲染「思考了 x.x 秒」折叠卡片。
数据只有一个来源，就是这里的 reasoning。

    import { reasoning } from './reasoning'
    reasoning.text      // 这次运行攒下的思考文字
    reasoning.seconds   // 思考时长（秒）；null = 还在思考
*/

import { reactive } from 'vue'

export const reasoning = reactive({
    text: '', // 这次运行攒下的思考文字（reasoning-delta 一条条接起来）
    seconds: null as number | null, // 思考时长（秒）；null = 还没想完
    startedAt: null as number | null, // 第一个思考字出现的时刻，用来算时长
})

// 新的一轮 send 来了：清零重新攒。
export function resetReasoning() {
    reasoning.text = ''
    reasoning.seconds = null
    reasoning.startedAt = null
}
