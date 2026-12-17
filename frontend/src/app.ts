/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变：
    ui.header   顶栏右侧放的组件，直接 push
    ui.aside    右侧栏放的组件，直接 push；为空时不显示右侧栏
    chat        这一个会话：history、draft（正在写出的回复）、running、send()、stop()
    config      整个 config.json（只读；改配置走后端，改完会推回来）

    import { ui, chat, config } from 'frontend'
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

export const config = reactive<Record<string, any>>({})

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

function replaceConfig(next: Record<string, any>) {
  for (const key of Object.keys(config)) delete config[key]
  Object.assign(config, next)
}

// 每次连上（第一次或重连）后端都先发 snapshot，整份替换；之后只收增量。
// 断线浏览器会自己重连；连接被判定失败（比如后端重启时开发代理回了错误）就过一秒重建。
export function connect() {
  const source = new EventSource('/api/events')
  source.addEventListener('snapshot', event => {
    const { config: next, ...rest } = JSON.parse((event as MessageEvent).data)
    Object.assign(chat, rest)
    replaceConfig(next)
  })
  source.onmessage = ({ data }) => receive(JSON.parse(data))
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) setTimeout(connect, 1000)
  }
}

function receive(event: any) {
  if (event.type === 'message') {
    chat.history.push(event.message)
    if (event.message.role === 'assistant') chat.draft = ''
  }
  else if (event.type === 'text' && !event.compact) chat.draft += event.text
  else if (event.type === 'request-error') chat.draft = ''
  else if (event.type === 'running') {
    chat.running = event.running
    if (!event.running) chat.draft = ''
  }
  else if (event.type === 'config') replaceConfig(event.config)
}
