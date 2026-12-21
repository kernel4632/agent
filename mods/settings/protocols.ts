/*
连接协议的单一来源：core 的 protocol 和每个供应商的 protocol 下拉框都从这里取。
新增协议只改这里。
*/
import type { Option } from './schema'

export const protocols: Option[] = [
    { value: 'chat', label: 'OpenAI Chat' },
    { value: 'responses', label: 'OpenAI Responses' },
    { value: 'anthropic', label: 'Anthropic' },
    { value: 'gemini', label: 'Gemini' },
]
