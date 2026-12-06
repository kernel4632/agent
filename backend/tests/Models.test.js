/*
模型卡片的字段翻译：能力 → media / reasoning / textTools，最大输出 → maxTokens，生成参数 → provider 透传。
这些字段来自设置页的模型编辑卡片；老配置没有它们时，resolve 的结果要和以前完全一样。
运行：cd backend && bun test --max-concurrency 1
*/
import { describe, expect, test } from 'bun:test'
import { Models } from '../features/Models.js'

// 最小配置：一个供应商一个模型，模型字段由每个用例自己补。
/** @param {Record<string, any>} model @param {Record<string, any>} provider */
const config = (model, provider = {}) => ({
    providers: [{ name: 'relay', baseURL: 'http://x', apiKey: 'secret', protocol: 'chat', ...provider, models: [{ id: 'm', context: 128000, ...model }] }],
})

describe('Models.resolve 字段翻译', () => {
    test('没有能力字段的老配置：不带 media / reasoning / textTools', () => {
        expect(Models.resolve(config({}), 'relay/m')).toEqual({
            model: 'm', baseURL: 'http://x', apiKey: 'secret', protocol: 'chat', maxContextTokens: 128000,
        })
    })

    test('输入能力逐项开 media，只开提到的；文本不算媒体', () => {
        expect(Models.resolve(config({ capabilities: ['text', 'image'] }), 'relay/m').media).toEqual({ image: true })
        expect(Models.resolve(config({ capabilities: ['text', 'image', 'audio', 'video', 'file'] }), 'relay/m').media).toEqual({ image: true, audio: true, video: true, file: true })
        expect(Models.resolve(config({ capabilities: ['text', 'tools'] }), 'relay/m')).not.toHaveProperty('media')
    })

    test('回传思考 → reasoning: send；只有推理输出 → strip；都没勾就不带', () => {
        expect(Models.resolve(config({ capabilities: ['text', 'reasoning-replay'] }), 'relay/m').reasoning).toBe('send')
        expect(Models.resolve(config({ capabilities: ['text', 'reasoning'] }), 'relay/m').reasoning).toBe('strip')
        expect(Models.resolve(config({ capabilities: ['text', 'reasoning', 'reasoning-replay'] }), 'relay/m').reasoning).toBe('send')
        expect(Models.resolve(config({ capabilities: ['text'] }), 'relay/m')).not.toHaveProperty('reasoning')
    })

    test('没有 tools 能力时改用文字协议；有 tools 就不带 textTools', () => {
        expect(Models.resolve(config({ capabilities: ['text'] }), 'relay/m').textTools).toBe(true)
        expect(Models.resolve(config({ capabilities: ['text', 'tools'] }), 'relay/m')).not.toHaveProperty('textTools')
        // 老字段 textTools 仍然生效：能力里没写 tools 也一样。
        expect(Models.resolve(config({ textTools: true, capabilities: ['text'] }), 'relay/m').textTools).toBe(true)
    })

    test('maxOutput → maxTokens，生成参数合进 provider；body 包成 provider.body 才进请求体', () => {
        const resolved = Models.resolve(config({
            maxOutput: 8192, temperature: 0.3, topP: 0.9, seed: 7, family: 'deepseek', body: { top_k: 40 },
        }), 'relay/m')
        expect(resolved.maxTokens).toBe(8192)
        // core 只把 provider.body 并进请求体；平铺的 top_k 会被 AI SDK 丢掉（实测）。
        expect(resolved.provider).toEqual({ temperature: 0.3, topP: 0.9, seed: 7, family: 'deepseek', body: { top_k: 40 } })
    })

    test('优先级：供应商 provider < 模型卡片 < 思考强度档位', () => {
        const resolved = Models.resolve(config(
            { capabilities: ['text', 'tools'], temperature: 0.3, maxOutput: 100 },
            { provider: { temperature: 0.5, headers: { 'x-a': '1' } } },
        ), 'relay/m')
        expect(resolved.provider).toEqual({ temperature: 0.3, headers: { 'x-a': '1' } })          // 卡片覆盖供应商
        const withEffort = config({ capabilities: ['text', 'tools'], temperature: 0.3, maxOutput: 100, efforts: { high: { provider: { temperature: 1 }, maxTokens: 20 } } })
        expect(Models.resolve(withEffort, 'relay/m', 'high')).toMatchObject({ maxTokens: 20, provider: { temperature: 1 } })
    })

    test('body 逐层合并：供应商、卡片、档位各加的请求参数都留着，同名以后者为准', () => {
        const layered = config(
            { capabilities: ['text', 'tools'], body: { top_k: 40, stop: ['a'] }, efforts: { high: { provider: { body: { stop: ['b'], seed: 1 } } } } },
            { provider: { body: { top_k: 10, repetition_penalty: 1.1 } } },
        )
        const resolved = Models.resolve(layered, 'relay/m', 'high')
        expect(resolved.provider.body).toEqual({ top_k: 40, repetition_penalty: 1.1, stop: ['b'], seed: 1 })
    })

    test('停用的供应商：模型仍列出并标 off，下拉标签带「已停用」', () => {
        const off = config({ name: 'Model M' }, { enabled: false })
        expect(Models.list(off)[0]).toMatchObject({ id: 'relay/m', off: true })
        expect(() => Models.resolve(off, 'relay/m')).toThrow('已关闭')
    })

    test('供应商 stream === false 时透传 stream: false，默认不带', () => {
        expect(Models.resolve(config({}, { stream: false }), 'relay/m').stream).toBe(false)
        expect(Models.resolve(config({}), 'relay/m')).not.toHaveProperty('stream')
    })

    test('列表带上模型卡片上的全部可编辑字段', () => {
        const list = Models.list(config({
            name: 'Model M', family: 'deepseek', capabilities: ['text', 'tools'], maxOutput: 8192,
            temperature: 0.3, topP: 0.9, seed: 7, body: { top_k: 40 },
        }))
        expect(list).toEqual([{
            id: 'relay/m', name: 'Model M', context: 128000,
            family: 'deepseek', capabilities: ['text', 'tools'], maxOutput: 8192,
            temperature: 0.3, topP: 0.9, seed: 7, body: { top_k: 40 },
        }])
    })

    test('深拷贝 body：改列表里的对象不会污染配置', () => {
        const original = config({ body: { top_k: 40 } })
        const [item] = Models.list(original)
        item.body.top_k = 1
        expect(original.providers[0].models[0].body.top_k).toBe(40)
    })
})
