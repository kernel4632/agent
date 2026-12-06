/*
把配置里的供应商和模型翻译成 agent-core 的连接参数，以及给前端的模型列表。
模型 id 对外是 `供应商名/模型 id`。某一档思考强度写的参数原样合进 core 的 config，代码不认识任何一家供应商。
压缩是例外：core 1.4 的 config.compact 是函数，这里把压缩模型的连接参数翻译成「用它给历史做总结」的函数。

模型卡片（旧版 ModelConfigEditor 的字段）在这里翻译成 core 的 config：
    capabilities 含 image/audio/video/file  → media: { image: true, ... }（只开提到的，都没提不传 media）
    capabilities 含 reasoning-replay         → reasoning: 'send'（把历史思考发回模型）
    capabilities 含 reasoning（无 replay）    → reasoning: 'strip'（思考只显示、不回传）
    capabilities 不含 tools                  → textTools: true（模型没有原生 tool_calls，改用文字协议）
    maxOutput / temperature / topP / seed / family / body → maxTokens 和 provider 透传对象
老配置没有 capabilities / maxOutput 这些字段，resolve 的结果和以前一样。

调用示例：
    Models.list(config)                        // 前端模型选择器用的列表
    Models.resolve(config, 'relay/grok', 'high')  // 交给 Agent.create / agent.config
    Models.compact(Models.resolve(config, id)) // core 的 compact 函数
*/

import { Agent } from '@kernel4632/agent-core'

// 压缩总结的提示词：让下一次请求拿到「还够用」的上下文，而不是文风优美的复述。
const COMPACT_SYSTEM = '你负责压缩一段 agent 的对话历史。把它压成一份简洁的中文总结，供后续工作继续使用。保留：任务目标、关键决定与结论、已完成的操作及其结果、重要的文件路径和数据、还没做完的事。不要客套和复述过程，直接输出总结正文。'

// 模型卡片上能勾的输入能力，和 core 的 media 开关一一对应。
const MEDIA = ['image', 'audio', 'video', 'file']
// 生成参数：core 把 provider 里的这些键交给 AI SDK（实测 temperature / topP / seed 会进请求体）。
const GEN_KEYS = ['temperature', 'topP', 'seed', 'family']

/** @param {Record<string, any>} model @returns {Record<string, boolean> | undefined} */
function media(model) {
    const capabilities = model.capabilities
    if (!Array.isArray(capabilities)) return undefined                                  // 老配置没标能力，不改变 core 的默认行为
    const switches = {}
    for (const item of MEDIA) if (capabilities.includes(item)) switches[item] = true   // 只打开明确勾上的
    return Object.keys(switches).length ? switches : undefined
}

/** @param {Record<string, any>} model @returns {'send' | 'strip' | undefined} */
function reasoning(model) {
    const capabilities = model.capabilities
    if (!Array.isArray(capabilities)) return undefined                                  // 没标就是没开，core 默认不处理思考块
    if (capabilities.includes('reasoning-replay')) return 'send'                        // 历史思考原样发回模型
    if (capabilities.includes('reasoning')) return 'strip'                              // 有思考块但只显示，不回传
    return undefined
}

/** @param {Record<string, any>} model @returns {Record<string, unknown> | undefined} */
function passthrough(model) {
    const extras = {}
    for (const key of GEN_KEYS) if (model[key] !== undefined) extras[key] = model[key]  // 卡片上填了就透传
    // core 只把 provider.body 并进请求体（实测平铺的 top_k 会被 AI SDK 丢掉），所以其他参数要单独包一层。
    if (model.body && typeof model.body === 'object' && !Array.isArray(model.body) && Object.keys(model.body).length) extras.body = { ...model.body }
    return Object.keys(extras).length ? extras : undefined
}

// provider 透传对象有三个来源：供应商的 provider、模型卡片、思考强度档位。
// 后写的键覆盖先写的，唯独 body（额外请求体）逐层合并——三处都可能加参数，整块覆盖会丢。
/** @param {...(Record<string, any> | undefined)} layers */
function mergeProvider(...layers) {
    const merged = {}
    for (const layer of layers) {
        if (!layer) continue
        for (const [key, value] of Object.entries(layer)) {
            if (key === 'body' && value && typeof value === 'object' && !Array.isArray(value)) merged.body = { ...merged.body, ...value }
            else merged[key] = value
        }
    }
    return merged
}

export const Models = {
    // 前端要的列表：id、显示名、上下文预算、思考强度，以及模型卡片上可编辑的全部字段（有才带）。
    // 供应商 enabled === false 的照旧列出，但打上 off 标记——设置页要能继续编辑它，会话里选模型时由 resolve 拦住。
    list(config) {
        const result = []
        for (const provider of config.providers ?? []) {
            for (const model of provider.models ?? []) {
                const efforts = model.efforts && Object.keys(model.efforts)
                result.push({
                    id: `${provider.name}/${model.id}`,
                    name: model.name ?? model.id,
                    context: model.context,
                    ...(efforts?.length ? { efforts } : {}),
                    ...(provider.enabled === false ? { off: true } : {}),
                    ...(model.family ? { family: model.family } : {}),
                    ...(Array.isArray(model.capabilities) ? { capabilities: [...model.capabilities] } : {}),
                    ...(model.maxOutput !== undefined ? { maxOutput: model.maxOutput } : {}),
                    ...(model.temperature !== undefined ? { temperature: model.temperature } : {}),
                    ...(model.topP !== undefined ? { topP: model.topP } : {}),
                    ...(model.seed !== undefined ? { seed: model.seed } : {}),
                    ...(model.body && Object.keys(model.body).length ? { body: { ...model.body } } : {}),   // 拷贝一份，列表被改成草稿时不污染配置
                })
            }
        }
        return result
    },

    /*
    把一个 `供应商/模型` 和可选的思考强度，翻译成 Agent.create / agent.config 能直接用的字段。
    找不到就抛错，让调用方知道是配置问题。
    供应商被关掉（enabled === false）也抛错：配置还在，但新对话和切换模型都不该用到它。
    模型卡片写 textTools: true 表示这个模型没有原生工具调用（接口不解析 tool_calls），
    core 会改用文字协议发工具说明、从回复文本里解析调用。
    */
    resolve(config, id, effort) {
        if (!id) throw new Error('未配置模型')
        const split = id.indexOf('/')
        if (split <= 0) throw new Error(`模型 id 必须是「供应商/模型」，收到 ${id}`)
        const providerName = id.slice(0, split)
        const modelId = id.slice(split + 1)
        const provider = (config.providers ?? []).find(item => item.name === providerName)
        if (!provider) throw new Error(`找不到供应商 ${providerName}`)
        if (provider.enabled === false) throw new Error(`供应商 ${providerName} 已关闭`)                  // 关了就不参与新请求
        const model = (provider.models ?? []).find(item => item.id === modelId)
        if (!model) throw new Error(`供应商 ${providerName} 里找不到模型 ${modelId}`)
        const extras = effort && model.efforts ? model.efforts[effort] : undefined
        if (effort && model.efforts && extras === undefined) throw new Error(`${id} 不支持思考强度 ${effort}`)
        const { provider: extraProvider, ...rest } = extras ?? {}                                       // 档位里写的其余 config 字段优先
        const providerExtra = mergeProvider(provider.provider, passthrough(model), extraProvider)        // 供应商 < 模型卡片 < 档位参数
        const capabilities = Array.isArray(model.capabilities) ? model.capabilities : undefined
        const switches = media(model), replay = reasoning(model)
        return {
            model: model.id,
            baseURL: provider.baseURL,
            apiKey: provider.apiKey,
            protocol: provider.protocol,
            maxContextTokens: model.context,
            ...(switches ? { media: switches } : {}),                                                   // 输入能力 → 媒体开关
            ...(replay ? { reasoning: replay } : {}),                                                   // 回传思考 / 只显示思考
            ...(model.textTools || (capabilities && !capabilities.includes('tools')) ? { textTools: true } : {}), // 没有原生工具时走文字协议
            ...(model.maxOutput !== undefined ? { maxTokens: model.maxOutput } : {}),                    // 最大输出 → core 的 maxTokens
            ...(provider.stream === false ? { stream: false } : {}),                                    // 供应商的流式开关
            ...rest,
            ...(Object.keys(providerExtra).length ? { provider: providerExtra } : {}),
        }
    },

    /*
    压缩：把「压缩模型」的连接参数变成 core 1.4 要的 compact 函数。
    失败记录不发（它只是渲染用的记录）；旧的压缩总结折成一段用户消息；压缩不限输出长度。
    返回 core 期望的消息数组（一条 role: 'compact' 的总结）。
    */
    compact(resolved) {
        const { maxTokens, ...ask } = resolved
        return async (history, { signal }) => {
            const messages = []
            for (const { id, request, ...message } of history) {
                if (message.role === 'error') continue
                if (message.role === 'compact') { messages.push({ role: 'user', content: `此前对话的总结：\n${message.content}` }); continue }
                messages.push(message)
            }
            const reply = await Agent.LLM.ask({ ...ask, system: COMPACT_SYSTEM, messages, signal })
            return [{ role: 'compact', content: reply.text }]
        }
    },
}
