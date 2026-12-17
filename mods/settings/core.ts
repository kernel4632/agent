/*
config.json 里 core 那一块的设置项：全部交给 agent-core（Agent.create 的参数），只有 port 是后端自己用的。
留空就用 agent-core 的默认值。基座把 loop.idleRounds 默认改成 1（答完一次就停）。
*/

import type { Section } from './schema'

export default {
    label: '基础（agent-core）',
    fields: {
        model: { type: 'string', label: '模型名', hint: '在「模型」里选了当前模型时，以那里为准' },
        baseURL: { type: 'string', label: '服务地址', hint: '同上' },
        apiKey: { type: 'secret', label: '密钥', hint: '同上' },
        protocol: {
            type: 'select',
            label: '协议',
            default: 'chat',
            options: [
                { value: 'chat', label: 'OpenAI Chat' },
                { value: 'responses', label: 'OpenAI Responses' },
                { value: 'anthropic', label: 'Anthropic' },
                { value: 'gemini', label: 'Gemini' },
            ],
        },
        system: { type: 'text', label: '系统提示词' },
        stream: { type: 'boolean', label: '流式输出', default: true },
        textTools: { type: 'boolean', label: '用文字模拟工具调用', default: false, hint: '给不支持原生工具的模型' },
        reasoning: {
            type: 'select',
            label: '历史里的思考',
            default: 'strip',
            options: [{ value: 'strip', label: '发送前摘掉' }, { value: 'send', label: '原样发回' }],
        },
        includeUsage: { type: 'boolean', label: '请求用量统计', default: true, hint: '不认 stream_options 的中转站关掉' },
        maxTokens: { type: 'number', label: '单次最大输出 token' },
        maxToolOutput: { type: 'number', label: '单个工具结果最多字符', hint: '留空不截断' },
        maxContextTokens: { type: 'number', label: '上下文预算 token', default: 128000 },
        compactThreshold: { type: 'number', label: '自动压缩阈值', default: 0.8, min: 0, max: 1, step: 0.05 },
        context: {
            type: 'object',
            label: '压缩后保留',
            fields: {
                head: { type: 'number', label: '开场用户回合', default: 0 },
                beforeSummary: { type: 'number', label: '总结前用户回合', default: 10 },
                budget: { type: 'number', label: '保留部分占预算', default: 0.3, step: 0.05 },
            },
        },
        loop: {
            type: 'object',
            label: '循环',
            fields: {
                idleRounds: { type: 'number', label: '连续几轮不调工具就结束', default: 1 },
                idleReminder: { type: 'text', label: '结束前的提醒' },
            },
        },
        requestTimeout: { type: 'number', label: '单次请求超时（毫秒）', hint: '留空不限' },
        retryMaxTries: { type: 'number', label: '最多重试次数', hint: '留空不限' },
        retryMaxElapsed: { type: 'number', label: '重试总时长上限（毫秒）' },
        retryBaseDelay: { type: 'number', label: '重试退避基数（毫秒）', default: 5000 },
        retryMaxDelay: { type: 'number', label: '单次退避上限（毫秒）', default: 600000 },
        port: { type: 'number', label: '端口', default: 3000, hint: '重启后生效' },
    },
} satisfies Section
