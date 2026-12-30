/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变（终端 TUI 也在用 chat，见 cli/tui/）：
    chat                           这一个会话，内容都来自 agent-core，网页不改动：
                                   history（agent-core 的 history）、draft（正在写出的正文）、reasoning（正在写出的思考）、
                                   compact（正在压缩上下文：原因、流式总结）、retry（请求失败后的重试信息）、
                                   warnings（agent-core 的 warning 事件）、
                                   answer（最后一次 send 的步数和用量）、
                                   run（正在跑的那次 send 的编号，null = 没在跑）、ready（有没有 agent，false = 还没选模型）、
                                   error（最后一次 send 抛的错，原样）、send()、stop()
                                   receive(event)  每条推送都经过它；模组包住它，处理自己的事件或拦截
                                   send / stop 的 base 参数是后端地址：网页不传（同源相对路径），终端 TUI 传 http://127.0.0.1:端口
    messageText(message)           把一条消息给人看的部分拼成文字（正文、工具调用、工具结果），网页和 TUI 共用
    messageReasoning(message)      把一条消息里的思考块拼成文字，网页和 TUI 共用

    import { chat } from 'frontend'
    chat.history
*/

import { reactive } from 'vue'

export interface Message {
    id?: string
    role: string
    content: unknown
    // assistant / compact 带请求记录；error 带的是错误信息（kind、model、protocol、attempt）。
    request?: Partial<RequestRecord> & { kind?: string; protocol?: string; attempt?: number }
}

// agent-core 挂到 assistant / compact 消息上的请求记录（request-end 事件里也有一份）。
export interface RequestRecord {
    model: string
    start: number
    first?: number
    duration: number
    usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number }
}

// agent-core 的用量（answer、compact-end 等处）。
export interface Usage {
    inputTokens: number
    outputTokens: number
    totalTokens: number
    cacheReadTokens: number
    cacheWriteTokens: number
}

// 把一条消息里给人看的部分拼成文字：正文、工具调用、工具结果。网页和 TUI 共用。
export function messageText(message: Message) {
    if (typeof message.content === 'string') return message.content
    if (!Array.isArray(message.content)) return ''
    return message.content
        .map((part: any) => {
            if (part.type === 'text') return part.text
            if (part.type === 'tool-call') return `调用工具 ${part.toolName}`
            if (part.type === 'tool-result') {
                return `${part.toolName} 返回：${JSON.stringify(part.output?.value ?? part.output)}`
            }
            return ''
        })
        .filter(Boolean)
        .join('\n')
}

// 把一条消息里的思考块拼成文字。网页和 TUI 共用。
export function messageReasoning(message: Message) {
    if (!Array.isArray(message.content)) return ''
    return message.content
        .filter((part: any) => part.type === 'reasoning' && part.text)
        .map((part: any) => part.text)
        .join('\n')
}

export const chat = reactive({
    history: [] as Message[],
    draft: '',
    reasoning: '',
    compact: null as null | { reason: string; text: string; reasoning: string },
    retry: null as null | { attempt: number; message: string; delay: number; maxTries?: number },
    warnings: [] as string[],
    answer: null as null | { reason: string; steps: number; usage: Usage },
    run: null as number | null,
    ready: false,
    error: null as null | { kind?: string; message: string },

    async send(text: string, base = '') {
        await fetch(`${base}/api/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text }),
        })
    },

    async stop(base = '') {
        await fetch(`${base}/api/stop`, { method: 'POST' })
    },

    // 只做显示：agent-core 的事件和 send 的开始结束，照着改界面上的状态。
    receive(event: any) {
        if (event.type === 'text-delta') {
            if (event.compact) {
                if (chat.compact) chat.compact.text += event.text
            } else chat.draft += event.text
        } else if (event.type === 'reasoning-delta') {
            if (event.compact) {
                if (chat.compact) chat.compact.reasoning += event.text
            } else chat.reasoning += event.text
        } else if (event.type === 'message') {
            chat.history.push(event.message)
            if (event.message.role === 'assistant') {
                chat.draft = ''
                chat.reasoning = ''
            }
        } else if (event.type === 'request-start') {
            if (!event.compact) chat.retry = null // 新的一次尝试开始了
        } else if (event.type === 'request-error') {
            if (event.compact) {
                if (event.retry && chat.compact) {
                    chat.compact.text = ''
                    chat.compact.reasoning = ''
                } else chat.compact = null
                return
            }
            // 失败那次尝试里冒出来的正文和思考作废（agent-core 不会写进 history）。
            chat.draft = ''
            chat.reasoning = ''
            chat.retry = event.retry
                ? {
                      attempt: event.attempt,
                      message: event.error.message,
                      delay: event.retry.delay,
                      maxTries: event.retry.maxTries,
                  }
                : null
        } else if (event.type === 'warning') {
            if (!chat.warnings.includes(event.message)) chat.warnings.push(event.message)
        } else if (event.type === 'compact-start') {
            chat.compact = { reason: event.reason, text: '', reasoning: '' }
        } else if (event.type === 'compact-end') {
            chat.compact = null
        } else if (event.type === 'send') {
            chat.run = event.run
            chat.error = null
            chat.draft = ''
            chat.reasoning = ''
            chat.compact = null
            chat.retry = null
            chat.warnings = []
            chat.answer = null
        } else if (event.type === 'answer' || event.type === 'error') {
            if (chat.run === event.run) {
                chat.run = null
                chat.draft = ''
                chat.reasoning = ''
                chat.compact = null
                chat.retry = null
                if (event.type === 'answer' && event.answer?.usage) {
                    chat.answer = { reason: event.answer.reason, steps: event.answer.steps, usage: event.answer.usage }
                }
            }
            if (event.type === 'error') chat.error = event.error
        } else if (event.type === 'ready') chat.ready = true
    },
})
