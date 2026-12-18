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
import { draft } from 'backend/draft'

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

// 第一次打开收一条 snapshot 整份替换，之后只收增量。每条推送都有编号，记下最后一个。
// 连接一断就关掉它，过一秒带上编号重连（只有这一条重连路径），后端只补发漏掉的事件。
// 后端重启过或漏得太多时，后端改发 snapshot，网页照样整份替换。
let last = ''

export function connect() {
  const source = new EventSource(`/api/events${last ? `?last=${encodeURIComponent(last)}` : ''}`)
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
    source.close()
    setTimeout(connect, 1000)
  }
}

function receive(event: any) {
  chat.draft = draft(chat.draft, event)
  if (event.type === 'message') chat.history.push(event.message)
  else if (event.type === 'running') chat.running = event.running
  else if (event.type === 'config') {
    replaceConfig(event.config)
    chat.model = event.model
  }
}
