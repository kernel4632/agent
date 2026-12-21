/*
用量统计的状态：这次 run 烧了多少 token、花了多久、请求了几次、上下文占了多少。
frontend/index.ts 包住 chat.receive 往里写；StatsLine.vue（消息下统计行）和 Ring.vue（上下文圆环）从这读。

    import { usage, resetUsage } from './usage'
    usage.output      // 这次 run 的总输出 token
    resetUsage()      // 清零，开始记新的 run
*/
import { reactive } from 'vue'

// 一个新 run 的零值：初始状态和 send 事件重置都用它，零值只有这一处定义。
const empty = () => ({
    steps: 0, // request-end 的次数（模型被调了几次）
    input: 0, // 输入 token 累计
    output: 0, // 输出 token 累计
    cacheRead: 0, // 缓存读取 token 累计
    cacheWrite: 0, // 缓存写入 token 累计
    elapsed: 0, // 请求耗时累计（毫秒，request.duration 相加，算 tok/s 用）
    ratio: 0, // 最新一次 before-ask 的上下文占比（0~1）
    threshold: 0, // 压缩阈值 token 数（before-ask 带来，超过就触发压缩）
})

export const usage = reactive(empty())

// 清零：send 事件到来时调用，新一轮的统计从头开始。
export function resetUsage() {
    Object.assign(usage, empty())
}
