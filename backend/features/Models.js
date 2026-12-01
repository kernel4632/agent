/*
把配置里的供应商和模型翻译成 agent-core 的连接参数，以及给前端的模型列表。
模型 id 对外是 `供应商名/模型 id`。某一档思考强度写的参数原样合进 core 的 config，代码不认识任何一家供应商。
压缩是例外：core 1.4 的 config.compact 是函数，这里把压缩模型的连接参数翻译成「用它给历史做总结」的函数。
*/

import { Agent } from '@kernel4632/agent-core'

// 压缩总结的提示词：让下一次请求拿到「还够用」的上下文，而不是文风优美的复述。
const COMPACT_SYSTEM = '你负责压缩一段 agent 的对话历史。把它压成一份简洁的中文总结，供后续工作继续使用。保留：任务目标、关键决定与结论、已完成的操作及其结果、重要的文件路径和数据、还没做完的事。不要客套和复述过程，直接输出总结正文。'

export const Models = {
    // 前端要的列表：id、显示名、支持的思考强度、上下文预算。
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
                })
            }
        }
        return result
    },

    /*
    把一个 `供应商/模型` 和可选的思考强度，翻译成 Agent.create / agent.config 能直接用的字段。
    找不到就抛错，让调用方知道是配置问题。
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
        const model = (provider.models ?? []).find(item => item.id === modelId)
        if (!model) throw new Error(`供应商 ${providerName} 里找不到模型 ${modelId}`)
        const extras = effort && model.efforts ? model.efforts[effort] : undefined
        if (effort && model.efforts && extras === undefined) throw new Error(`${id} 不支持思考强度 ${effort}`)
        const { provider: extraProvider, ...rest } = extras ?? {}
        return {
            model: model.id,
            baseURL: provider.baseURL,
            apiKey: provider.apiKey,
            protocol: provider.protocol,
            maxContextTokens: model.context,
            ...(model.textTools ? { textTools: true } : {}),
            ...rest,
            ...(provider.provider || extraProvider ? { provider: { ...provider.provider, ...extraProvider } } : {}),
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
