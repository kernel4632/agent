/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变：
    ui.header   顶栏右侧放的组件，直接 push
    ui.aside    右侧栏放的组件，直接 push；为空时不显示右侧栏
    chat        这一个会话：history、draft（正在写出的回复）、running、model（现在用的模型名，空 = 没选）、send()、stop()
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
  model: '',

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

// 第一次打开收一条 snapshot 整份替换，之后只收增量。每条推送都有编号，记下最后一个：
// 断线时浏览器自己重连并带上它（Last-Event-ID），后端只补发漏掉的事件，不再重发整份历史。
// 连接被判定失败（比如后端重启时开发代理回了错误）就过一秒重建，用 ?last= 带上编号。
// 后端重启过或漏得太多时，后端会改发 snapshot，网页照样整份替换。
let last = ''

export function connect() {
  const source = new EventSource(last ? `/api/events?last=${encodeURIComponent(last)}` : '/api/events')
  source.addEventListener('snapshot', event => {
    last = (event as MessageEvent).lastEventId
    const { config: next, ...rest } = JSON.parse((event as MessageEvent).data)
    Object.assign(chat, rest)
    replaceConfig(next)
  })
  source.onmessage = event => {
    last = event.lastEventId
    receive(JSON.parse(event.data))
  }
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
  else if (event.type === 'config') {
    replaceConfig(event.config)
    chat.model = event.model
  }
}
