/*
usage 模组测试：不起服务，直接把事件喂给 chat.receive（mods/usage/frontend/index.ts 包住了它），
验证这次 run 的统计：request-end 累计步数和 token、send 清零、before-ask 记占比和压缩阈值。
*/
import { expect, test } from 'bun:test'
import { chat } from '../frontend/src/app'
import { usage } from '../mods/usage/frontend/usage'
import '../mods/usage/frontend/index' // 副作用：包住 chat.receive、把组件推进槽位

// 构一条 request-end 事件：token 数和耗时随参数变，形状照 agent-core（见 backend/app.ts 的事件表）。
const requestEnd = (input: number, output: number, cacheRead: number, duration: number) => ({
    type: 'request-end',
    usage: {
        inputTokens: input,
        outputTokens: output,
        totalTokens: input + output,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: 0,
    },
    request: { model: 'mock', start: 0, duration },
})

test('几条 request-end 后：步数、token、耗时累计正确', () => {
    chat.receive({ type: 'send', run: 1, text: '你好' })
    chat.receive(requestEnd(100, 20, 30, 1000))
    chat.receive(requestEnd(200, 50, 40, 2000))
    expect(usage.steps).toBe(2)
    expect(usage.input).toBe(300)
    expect(usage.output).toBe(70)
    expect(usage.cacheRead).toBe(70)
    expect(usage.elapsed).toBe(3000)
})

test('send 后：全部清零，开始记新一轮', () => {
    chat.receive({ type: 'send', run: 2, text: '再来' })
    expect(usage.steps).toBe(0)
    expect(usage.input).toBe(0)
    expect(usage.output).toBe(0)
    expect(usage.cacheRead).toBe(0)
    expect(usage.cacheWrite).toBe(0)
    expect(usage.elapsed).toBe(0)
    expect(usage.ratio).toBe(0)
    expect(usage.threshold).toBe(0)
})

test('before-ask 后：ratio 和压缩阈值正确', () => {
    chat.receive({
        type: 'before-ask',
        tokens: 8000,
        budget: 64000,
        compactThreshold: 56000,
        ratio: 0.125,
        ratioSource: 'usage',
        inject: () => {},
    })
    expect(usage.ratio).toBe(0.125)
    expect(usage.threshold).toBe(56000)
})
