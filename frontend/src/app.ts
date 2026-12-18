/*
前端里可以直接改的东西。都是 Vue 响应式对象，改了界面马上跟着变：
    ui.header   顶栏右侧放的组件，直接 push
    ui.aside    右侧栏放的组件，直接 push；为空时不显示右侧栏
    chat        这一个会话，内容都来自 agent-core，网页不改动：
                history（agent-core 的 history）、draft（正在写出的回复，网页把 text-delta 接起来显示）、
                run（正在跑的那次 send 的编号，null = 没在跑）、ready（有没有 agent，false = 还没选模型）、
                error（最后一次 send 抛的错，原样）、send()、stop()
                receive(event)  每条推送都经过它；模组包住它，处理自己的事件或拦截
    config      整个 config.json（只读；第一次连上时来自 snapshot，之后由改配置的模组更新）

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
  run: null as number | null,
  ready: false,
  error: null as null | { kind?: string, message: string },

  async send(text: string) {
    await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
  },

  async stop() {
    await fetch('/api/stop', { method: 'POST' })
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

export function replaceConfig(next: Record<string, any>) {
  for (const key of Object.keys(config)) delete config[key]
  Object.assign(config, next)
}

// 第一次打开收一条 snapshot 整份替换，再把 tail（history 里还没有的事件）重放一遍；之后只收增量。
// 每条推送都有编号，记下最后一个。连接一断就关掉它，过一秒带上编号重连（只有这一条重连路径），后端只补发漏掉的事件。
// 后端重启过或漏得太多时，后端改发 snapshot，网页照样整份替换。
let last = ''

export function connect() {
  const source = new EventSource(`/api/events${last ? `?last=${encodeURIComponent(last)}` : ''}`)
  source.addEventListener('snapshot', event => {
    last = (event as MessageEvent).lastEventId
    const { history, ready, run, config: next, tail } = JSON.parse((event as MessageEvent).data)
    Object.assign(chat, { history, ready, run, draft: '', error: null })
    replaceConfig(next)
    for (const item of tail) chat.receive(item)
  })
  source.onmessage = event => {
    last = event.lastEventId
    chat.receive(JSON.parse(event.data))
  }
  source.onerror = () => {
    source.close()
    setTimeout(connect, 1000)
  }
}
