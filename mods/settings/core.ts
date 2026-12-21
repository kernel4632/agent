/*
config.json 里 core 和 server 两块的设置项。
core 原样交给 agent-core，所以用 Section<CoreConfig> 锁住：字段名必须是 agent-core 的 Config 里真有的，它改名这里就类型报错。
默认值只写 agent-core 自己的默认值，用来在表单里显示「不填是多少」；基座自己的默认值写在 config.example.json。
model / compact / output / provider 这几项是函数或对象，不在表单里改，直接写 config.json。
*/

import type { CoreConfig } from 'backend'
import type { Config } from 'backend/config'
import type { Section } from './schema'

const protocols = [
    { value: 'chat', label: 'OpenAI Chat' },
    { value: 'responses', label: 'OpenAI Responses' },
    { value: 'anthropic', label: 'Anthropic' },
    { value: 'gemini', label: 'Gemini' },
]

export const core: Section<CoreConfig> = {
    label: '基础（agent-core）',
    fields: {
        baseURL: { type: 'string', label: '服务地址', hint: '在「模型」里选了当前模型时，以那里为准' },
        apiKey: { type: 'secret', label: '密钥', hint: '同上' },
        protocol: { type: 'select', label: '协议', default: 'chat', options: protocols, hint: '同上' },
        system: { type: 'text', label: '系统提示词' },
        media: {
            type: 'object',
            label: '发给模型的媒体',
            fields: {
                image: { type: 'boolean', label: '图片', default: false },
                audio: { type: 'boolean', label: '音频', default: false },
                video: { type: 'boolean', label: '视频', default: false },
                file: { type: 'boolean', label: '文件', default: false },
            },
        },
        request: {
            type: 'object',
            label: '请求',
            fields: {
                stream: { type: 'boolean', label: '流式输出', default: true },
                maxTokens: { type: 'number', label: '单次最大输出 token' },
                includeUsage: {
                    type: 'boolean',
                    label: '请求用量统计',
                    default: true,
                    hint: '不认 stream_options 的中转站关掉',
                },
                reasoning: {
                    type: 'select',
                    label: '历史里的思考',
                    default: 'strip',
                    options: [
                        { value: 'strip', label: '发送前摘掉' },
                        { value: 'send', label: '原样发回' },
                    ],
                },
                textTools: {
                    type: 'boolean',
                    label: '用文字模拟工具调用',
                    default: false,
                    hint: '给不支持原生工具的模型',
                },
            },
        },
        maxToolOutput: { type: 'number', label: '单个工具结果最多字符', hint: '留空不截断' },
        parallelTools: { type: 'boolean', label: '并行调用工具', default: false },
        maxContextTokens: { type: 'number', label: '上下文预算 token', default: 128000 },
        compact: {
            type: 'object',
            label: '压缩',
            fields: {
                threshold: { type: 'number', label: '自动压缩阈值', default: 0.8, min: 0, max: 1, step: 0.05 },
                front: { type: 'number', label: '压缩后保留的开场回合', default: 0 },
            },
        },
        loop: {
            type: 'object',
            label: '循环',
            fields: {
                idleRounds: { type: 'number', label: '连续几轮不调工具就结束', default: 3 },
                idleReminder: { type: 'text', label: '结束前的提醒' },
            },
        },
        retry: {
            type: 'object',
            label: '重试',
            fields: {
                maxTries: { type: 'number', label: '最多重试次数', hint: '留空不限' },
                maxElapsed: { type: 'number', label: '重试总时长上限（毫秒）', hint: '留空不限' },
                baseDelay: { type: 'number', label: '退避基数（毫秒）', default: 5000 },
                maxDelay: { type: 'number', label: '单次退避上限（毫秒）', default: 600000 },
                timeout: { type: 'number', label: '单次请求超时（毫秒）', hint: '留空不限' },
            },
        },
    },
}

export const server: Section<Config['server']> = {
    label: '服务',
    fields: {
        port: { type: 'number', label: '端口', hint: '重启后生效；启动时 --port 优先' },
        hostname: { type: 'string', label: '监听地址', hint: '0.0.0.0 = 谁都能连；重启后生效；启动时 --hostname 优先' },
        devPort: { type: 'number', label: '开发模式网页端口', hint: 'bun run dev 用，重启后生效' },
    },
}
