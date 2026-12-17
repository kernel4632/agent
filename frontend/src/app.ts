/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变：
    ui.header   顶栏右侧放的组件，直接 push
    ui.aside    右侧栏放的组件，直接 push；为空时不显示右侧栏
    chat        这一个会话：history、draft（正在写出的回复）、running、send()、stop()

    import { ui, chat } from 'frontend'
    ui.header.push(MyButton)
*/

import { reactive, shallowReactive, type Component } from 'vue'

export interface Message {
  id?: string
  role: string
  content: unknown
}

export const ui = {
  header: shallowReactive<Component[]>([]),
  aside: shallowReactive<Component[]>([]),
}

export const chat = reactive({
  history: [] as Message[],
  draft: '',
  running: false,

  async send(text: string) {
    await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
  },

  async stop() {
    await fetch('/api/stop', { method: 'POST' })
  },
})

// 每次连上推送（包括后端重启后自动重连）都重新取一次历史；先连推送再取，取的期间到的新消息不会漏。
export function connect() {
  const source = new EventSource('/api/events')
  source.onmessage = ({ data }) => receive(JSON.parse(data))
  source.onopen = async () => {
    const state = await fetch('/api/history').then(response => response.json())
    chat.history = state.history
    chat.running = state.running
  }
}

function receive(event: any) {
  if (event.type === 'message') {
    if (!chat.history.some(message => message.id && message.id === event.message.id)) chat.history.push(event.message)
    if (event.message.role === 'assistant') chat.draft = ''
  }
  else if (event.type === 'text' && !event.compact) chat.draft += event.text
  else if (event.type === 'request-error') chat.draft = ''
  else if (event.type === 'running') {
    chat.running = event.running
    if (!event.running) chat.draft = ''
  }
}
