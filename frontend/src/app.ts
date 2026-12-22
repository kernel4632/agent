/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变（终端 TUI 也在用 chat，见 cli/tui/）：
    ui                             界面槽位：每项都是组件数组，模组 push 组件进来，基座按位置渲染（为空不占位）。
                                   header / aside        顶栏右侧 / 右侧栏
                                   menu                 更多菜单内的 m3e-menu-item
                                   sidebar              左侧栏内容（会话列表）
                                   tabs                 顶部标签条（顶部标签模式才显示）
                                   title                顶栏中间的标题区
                                   topbar               顶栏右侧动作区
                                   home                 没打开会话时的主区域（history 和 draft 都空时显示）
                                   message              单条消息的渲染组件，拿到 message prop；没填回落 messageText 纯文本
                                   messageFooter        每条消息下方的附加区，拿到 message prop
                                    composerLayout       输入岛布局组件，接收 input / submit 两个具名插槽
                                   approvals            输入岛上方的审批卡片区
                                   message / messageFooter 填多个时基座只用第一个。
    settings                       设置页的分组：每项是 { name, section }，section 的形状由填它的模组自己定
                                   （加载器按加载顺序 push 进来，被关掉的模组不在里面）
    chat                           这一个会话，内容都来自 agent-core，网页不改动：
                                   history（agent-core 的 history）、draft（正在写出的回复，网页把 text-delta 接起来显示）、
                                   run（正在跑的那次 send 的编号，null = 没在跑）、ready（有没有 agent，false = 还没选模型）、
                                   error（最后一次 send 抛的错，原样）、send()、stop()
                                   receive(event)  每条推送都经过它；模组包住它，处理自己的事件或拦截
                                   send / stop 的 base 参数是后端地址：网页不传（同源相对路径），终端 TUI 传 http://127.0.0.1:端口
    config                         整个 config.json（只读；第一次连上时来自 snapshot，之后由改配置的模组更新）
    replaceConfig(next)            整份换掉 config（后端推来新配置时用）
    messageText(message)           把一条消息给人看的部分拼成文字（正文、工具调用、工具结果），网页和 TUI 共用

    import { ui, chat, config } from 'frontend'
    ui.header.push(MyButton)
    ui.sidebar.push(SessionList)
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
    header: shallowReactive<Component[]>([]), // 顶栏右侧动作区
    menu: shallowReactive<Component[]>([]), // 更多菜单中的低频操作
    aside: shallowReactive<Component[]>([]), // 右侧栏（为空时不显示）
    sidebar: shallowReactive<Component[]>([]), // 左侧栏内容（会话列表）
    tabs: shallowReactive<Component[]>([]), // 顶部标签条（顶部标签模式才显示）
    title: shallowReactive<Component[]>([]), // 顶栏中间的标题区
    topbar: shallowReactive<Component[]>([]), // 顶栏右侧动作区
    home: shallowReactive<Component[]>([]), // 没打开会话时的主区域（history 和 draft 都空时显示）
    message: shallowReactive<Component[]>([]), // 单条消息的渲染组件，拿到 message prop；没填回落 messageText 纯文本
    messageFooter: shallowReactive<Component[]>([]), // 每条消息下方的附加区，拿到 message prop
    composerLayout: shallowReactive<Component[]>([]), // 输入岛布局组件；为空时使用基本单行布局
    approvals: shallowReactive<Component[]>([]), // 输入岛上方的审批卡片区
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
    current: '' as string, // 当前会话 id（sessions 模组维护）；空 = 没打开会话，基座显示 home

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
