/*
供应商接口类型表：旧前端 PROVIDER_TYPES 的现状版，只保留后端 Models.resolve 认得的四种 protocol。
添加供应商的底部弹层、详情的接口下拉、列表卡片的标签都从这里取，改一处就全改。
调用示例：
    import { PROTOCOLS, protocolLabel } from './protocols.js'
    PROTOCOLS.map(item => item.value)        // ['chat', 'responses', 'anthropic', 'gemini']
    protocolLabel('chat')                    // 'OpenAI 兼容'
*/
/** @typedef {{ value: string, label: string, hint: string, url: string }} Protocol */

/** @type {Protocol[]} */
export const PROTOCOLS = [
    { value: 'chat', label: 'OpenAI 兼容', hint: 'OpenAI、DeepSeek 和兼容 /chat/completions 的服务', url: 'https://api.openai.com/v1' },
    { value: 'responses', label: 'OpenAI Responses', hint: '使用 Responses 接口的服务', url: 'https://api.openai.com/v1' },
    { value: 'anthropic', label: 'Anthropic', hint: 'Claude 和兼容 Messages 接口的服务', url: 'https://api.anthropic.com/v1' },
    { value: 'gemini', label: 'Google Gemini', hint: 'Gemini 原生 Generate Content 接口', url: 'https://generativelanguage.googleapis.com/v1beta' },
]

/** @param {string} [value] */
export const protocolLabel = value => PROTOCOLS.find(item => item.value === value)?.label || value || ''
