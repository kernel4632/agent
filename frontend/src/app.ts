/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变（终端 TUI 也在用 chat，见 cli/tui/）：
    ui.header / ui.aside   顶栏右侧 / 右侧栏放的组件，直接 push；aside 为空时不显示右侧栏
    settings               设置页的分组：每项是 { name, section }，section 的形状由填它的模组自己定
                           （加载器按加载顺序 push 进来，被关掉的模组不在里面）
    chat                   这一个会话，内容都来自 agent-core，网页不改动：
                           history（agent-core 的 history）、draft（正在写出的回复，网页把 text-delta 接起来显示）、
                           run（正在跑的那次 send 的编号，null = 没在跑）、ready（有没有 agent，false = 还没选模型）、
                           error（最后一次 send 抛的错，原样）、send()、stop()
                           receive(event)  每条推送都经过它；模组包住它，处理自己的事件或拦截
                           send / stop 的 base 参数是后端地址：网页不传（同源相对路径），终端 TUI 传 http://127.0.0.1:端口
    config                 整个 config.json（只读；第一次连上时来自 snapshot，之后由改配置的模组更新）
    replaceConfig(next)    整份换掉 config（后端推来新配置时用）
    messageText(message)   把一条消息给人看的部分拼成文字（正文、工具调用、工具结果），网页和 TUI 共用

    import { ui, chat, config } from 'frontend'
    ui.header.push(MyButton)
*/

import { reactive, shallowReactive, type Component } from 'vue'
import type { Config } from 'backend/config'

export interface Message {
    id?: string
    role: string
    content: unknown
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

export const ui = {
    header: shallowReactive<Component[]>([]),
    aside: shallowReactive<Component[]>([]),
}

// 设置页的分组：每项是 { name, section }，section 的形状由填它的模组自己定。
export const settings = shallowReactive<{ name: string; section: any }[]>([])

// 第一次 snapshot 到来前是空的，所以用空对象占位；之后由 replaceConfig 整份换掉。
export const config = reactive({} as Config)

export const chat = reactive({
    history: [] as Message[],
    draft: '',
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
        if (event.type === 'text-delta' && !event.compact) chat.draft += event.text
        else if (event.type === 'message') {
            chat.history.push(event.message)
            chat.draft = ''
        } else if (event.type === 'request-error') chat.draft = ''
        else if (event.type === 'send') {
            chat.run = event.run
            chat.error = null
        } else if (event.type === 'answer' || event.type === 'error') {
            if (chat.run === event.run) {
                chat.run = null
                chat.draft = ''
            }
            if (event.type === 'error') chat.error = event.error
        } else if (event.type === 'ready') chat.ready = true
    },
})

// 整份换掉 config：先清空再赋值，保持响应式对象本身不变。
export function replaceConfig(next: Config) {
    for (const key of Object.keys(config)) delete config[key]
    Object.assign(config, next)
}
