/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变（终端 TUI 也在用 chat，见 cli/tui/）：
    chat                           这一个会话，内容都来自 agent-core，网页不改动：
                                   history（agent-core 的 history）、draft（正在写出的正文）、reasoning（正在写出的思考）、
                                   tools（正在跑的工具：参数、输出、状态、起止时间）、
                                   compact（正在压缩上下文：原因、流式总结）、retry（请求失败后的重试信息）、
                                   warnings（agent-core 的 warning 事件）、approvals（等待用户决定的工具审批）、
                                   answer（最后一次 send 的步数和用量）、
                                   run（正在跑的那次 send 的编号，null = 没在跑）、ready（有没有 agent，false = 还没选模型）、
                                   error（最后一次 send 抛的错，原样）、send()、stop()、approve()（放行或拒绝某个工具审批）
                                   receive(event)  每条推送都经过它；模组包住它，处理自己的事件或拦截
                                   send / stop / approve 的 base 参数是后端地址：网页不传（同源相对路径），终端 TUI 传 http://127.0.0.1:端口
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

// 正在等用户决定的工具审批。
export interface Approval {
    toolCallId: string
    toolName: string
}

// 正在跑的工具（来自 tool-input-* / tool-call / tool-run / tool-output / tool-result 事件）。
export interface LiveTool {
    toolCallId: string
    toolName: string
    input: string
    output: string
    status: 'writing' | 'ready' | 'running' | 'done' | 'error' | 'cancelled'
    start?: number
    end?: number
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

// 在 chat.tools 里找这个工具，没有就新建一条。
function liveTool(toolCallId: string, toolName: string) {
    let tool = chat.tools.find(item => item.toolCallId === toolCallId)
    if (!tool) {
        chat.tools.push({ toolCallId, toolName: toolName || '工具', input: '', output: '', status: 'writing' })
        tool = chat.tools[chat.tools.length - 1]
    }
    return tool
}

// 把对象值写成看得懂的文字。
function pretty(value: unknown) {
    if (typeof value === 'string') return value
    return JSON.stringify(value, null, 2) ?? ''
}

// 工具结果的文字：和 messageText 里 tool-result 的写法一致。
function outputText(output: any) {
    if (typeof output === 'string') return output
    if (output === undefined) return ''
    return JSON.stringify(output?.value ?? output) ?? ''
}

export const chat = reactive({
    history: [] as Message[],
    draft: '',
    reasoning: '',
    tools: [] as LiveTool[],
    compact: null as null | { reason: string; text: string; reasoning: string },
    retry: null as null | { attempt: number; message: string; delay: number; maxTries?: number },
    warnings: [] as string[],
    approvals: [] as Approval[],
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

    async approve(toolCallId: string, allow: boolean, reason?: string, base = '') {
        await fetch(`${base}/api/approve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ toolCallId, allow, reason }),
        })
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
            if (event.message.role === 'tool') chat.tools = []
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
            // 失败那次尝试里冒出来的正文、思考和工具作废（agent-core 不会写进 history）。
            chat.draft = ''
            chat.reasoning = ''
            chat.tools = []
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
        } else if (event.type === 'tool-input-start') {
            liveTool(event.toolCallId, event.toolName)
        } else if (event.type === 'tool-input-delta') {
            const tool = chat.tools.find(item => item.toolCallId === event.toolCallId)
            if (tool) tool.input += event.delta
        } else if (event.type === 'tool-input-end') {
            const tool = chat.tools.find(item => item.toolCallId === event.toolCallId)
            if (tool) tool.status = 'ready'
        } else if (event.type === 'tool-call') {
            const tool = liveTool(event.call.toolCallId, event.call.toolName)
            if (!tool.input) tool.input = event.call.invalid ?? pretty(event.call.input)
            if (tool.status === 'writing') tool.status = 'ready'
        } else if (event.type === 'tool-run') {
            const tool = liveTool(event.toolCallId, event.toolName)
            tool.status = 'running'
            tool.start = event.start
        } else if (event.type === 'tool-output') {
            liveTool(event.toolCallId, '').output += event.data
        } else if (event.type === 'tool-result') {
            const result = event.result
            const tool = liveTool(result.toolCallId, result.toolName)
            tool.input = tool.input || pretty(result.input)
            tool.status = result.error ? 'error' : result.cancelled ? 'cancelled' : 'done'
            const text = result.error ?? (result.cancelled ? '已取消' : outputText(result.output))
            if (text && !tool.output.includes(text)) tool.output = tool.output ? `${tool.output}\n${text}` : text
            tool.start = result.start ?? tool.start
            tool.end = result.end
        } else if (event.type === 'tool-approve') {
            if (!chat.approvals.some(item => item.toolCallId === event.toolCallId)) {
                chat.approvals.push({ toolCallId: event.toolCallId, toolName: event.toolName })
            }
        } else if (event.type === 'approval-done') {
            chat.approvals = chat.approvals.filter(item => item.toolCallId !== event.toolCallId)
        } else if (event.type === 'send') {
            chat.run = event.run
            chat.error = null
            chat.draft = ''
            chat.reasoning = ''
            chat.tools = []
            chat.compact = null
            chat.retry = null
            chat.warnings = []
            chat.approvals = []
            chat.answer = null
        } else if (event.type === 'answer' || event.type === 'error') {
            if (chat.run === event.run) {
                chat.run = null
                chat.draft = ''
                chat.reasoning = ''
                chat.tools = []
                chat.compact = null
                chat.retry = null
                chat.approvals = []
                if (event.type === 'answer' && event.answer?.usage) {
                    chat.answer = { reason: event.answer.reason, steps: event.answer.steps, usage: event.answer.usage }
                }
            }
            if (event.type === 'error') chat.error = event.error
        } else if (event.type === 'ready') chat.ready = true
    },
})
