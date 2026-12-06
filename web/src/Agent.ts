/*
后端 Agent 的前端镜像：一份与 agent-core 相同的响应式历史，加上“此刻正在发生”的几项实时状态。
历史只按 core 的 message 事件追加（core 写什么，这里就出现什么）；实时状态只在事件真的到达时出现，
所以界面上看到的永远是真实状态：没收到 request-start 就没有请求条，用户消息也等 core 收下才出现。
running / stopped 由推送通道的 run 帧驱动，多个页签看到的是同一份状态。
*/

import { reactive } from 'vue'
import type { Event, Message, ToolCall } from '@kernel4632/agent-core'
import { API, type Push, type Snapshot } from './api'

export type LivePart =
  | { type: 'reasoning' | 'text'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: string; call?: ToolCall }
type CompactReason = Extract<Event, { type: 'compact-start' }>['reason']
export interface Live { model: string; start: number; attempt: number; first?: number; compact?: true; parts: LivePart[] }

interface State {
  history: Message[]
  live: Live | null
  retry: { attempt: number; until: number } | null
  runs: Record<string, string>
  compacting: CompactReason | null
  running: boolean
  stopped: boolean
  fault: string
  model: string; effort?: string; models: Snapshot['models']
  extras: Record<string, unknown>
}

const state: State = reactive({
  history: [],          // 历史消息，只按 core 的 message 事件追加
  live: null,           // 正在生成的那条（请求开始就有了）
  retry: null,          // 失败后的重试倒计时
  runs: {},             // 正在运行的工具调用 id → 实时输出
  compacting: null,     // 正在压缩的原因
  running: false,       // 会话是否在跑
  stopped: false,        // 上一次运行是否被用户停止
  fault: '',            // 发送/压缩时遇到的错误，显示在对话流末尾
  model: '',            // 当前模型 id
  effort: undefined,    // 当前思考强度
  models: [],           // 前端模型选择器的候选
  extras: {},           // 后端快照里的扩展字段（permission 的待审批等）
})

let disconnect: (() => void) | undefined
const clearLive = () => Object.assign(state, { live: null, retry: null, compacting: null, runs: {} })

function apply(snapshot: Snapshot) {
  // 快照字段拆开：history/tail/running 是固定字段，fault 之外的非列名字段全归扩展
  const { history, tail, running, retryUntil, model, effort, models, fault, ...extras }
    = snapshot as Snapshot & Record<string, unknown>
  // 整份替换：快照是唯一真相，重连/刷新都从它重建界面状态。
  Object.assign(state, {
    history,
    model,
    effort,
    models,
    running,                                // 运行中刷新页面，状态照旧
    stopped: false,                         // 快照里没有「停止」这一说，重连后总是未停止
    fault: typeof fault === 'string' ? fault : '',
    live: null,                             // 进行中的片段由 tail 重放
    runs: {},
    compacting: null,
    retry: retryUntil ? { attempt: 0, until: retryUntil as number } : null,
    extras,                                 // 扩展自带字段（permission 的待审批）
  })
  for (const event of tail ?? []) receive(event)   // 尾巴按序喂给 receive，界面就接上了
}

function push(name: string, data: any) {
  if (name === 'run') {
    // 运行状态帧：start/end/stopped/error 四态，end 类同时清掉实时片段
    if (data.state === 'start') Object.assign(state, { running: true, stopped: false, fault: '' })
    else if (data.state === 'end') { state.running = false; clearLive() }
    else if (data.state === 'stopped') { Object.assign(state, { running: false, stopped: true }); clearLive() }
    else if (data.state === 'error') { Object.assign(state, { running: false, fault: data.message ?? '' }); clearLive() }
    return
  }
  if (name === 'cut') {
    // 历史被截断：整份换掉，或从某条之后剪掉
    if (data.history) state.history = data.history
    else if (data.messageId) {
      const index = state.history.findIndex(message => message.id === data.messageId)
      if (index >= 0) state.history.splice(index)
    }
    return
  }
  Agent.push?.(name, data)                          // 其余是后端扩展推送，交给扩展监听
}

function receive(event: Event) {
  const live = state.live
  switch (event.type) {
    case 'message':                                  // core 收下并写进历史：界面才出现这条消息
      state.history.push(event.message)
      return
    case 'request-start':                            // 一次请求开始：清掉重试态，开一条实时请求
      state.retry = null
      state.live = {
        model: event.model,
        start: event.start,
        attempt: event.attempt,
        compact: event.compact,
        parts: [],
      }
      return
    case 'reasoning': case 'text': {                 // 思考/正文片段：接到 live.parts 末尾，同类合并
      if (!live) return
      live.first ??= Date.now() - live.start         // 记下首字延迟
      const last = live.parts.at(-1)
      if (last?.type === event.type) last.text += event.text
      else live.parts.push({ type: event.type, text: event.text })
      return
    }
    case 'tool-input-start':                         // 模型开始写调用参数：开一个工具片段
      live?.parts.push({
        type: 'tool-call',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: '',
      })
      return
    case 'tool-input': {                             // 参数流式接长
      const part = live?.parts.find(item => item.type === 'tool-call' && item.toolCallId === event.toolCallId)
      if (part?.type === 'tool-call') part.input += event.delta
      return
    }
    case 'tool-call': {                              // 参数写完：补上解析好的调用对象（结构化 input）
      const found = live?.parts.find(item => item.type === 'tool-call' && item.toolCallId === event.call.toolCallId)
      const part = found ?? {
        type: 'tool-call' as const,
        toolCallId: event.call.toolCallId,
        toolName: event.call.toolName,
        input: '',
      }
      if (part.type !== 'tool-call') return
      Object.assign(part, { call: event.call, input: JSON.stringify(event.call.input ?? {}) })
      if (!found) live?.parts.push(part)
      return
    }
    case 'request-end':                              // 请求正常结束：live 清空，等 message 落历史
      state.live = null
      return
    case 'request-error':                            // 请求失败：live 清空；还会重试就记倒计时
      state.live = null
      state.retry = event.retry ? { attempt: event.attempt, until: Date.now() + event.retry.delay } : null
      return
    case 'tool-run':                                 // 工具真正开始跑：开一条实时输出
      state.runs[event.toolCallId] = ''
      return
    case 'tool-output':                              // 工具输出流式追加
      if (event.toolCallId in state.runs) state.runs[event.toolCallId] += event.data
      return
    case 'tool-result':                              // 工具结束：实时输出收掉
      delete state.runs[event.result.toolCallId]
      return
    case 'compact-start':                            // 压缩开始：对话流里出现「正在压缩」
      state.compacting = event.reason
      return
    case 'compact-end':                              // 压缩结束
      state.compacting = null
      return
    case 'warning':                                  // core 的提醒只进控制台，不打扰界面
      console.warn('[agent-core]', event.message)
  }
}

async function pack(text: string, files: File[]) {
  if (!files.length) return text                                  // 没附件就是纯文本
  // 每个附件读成 base64：图片走 image，其余走 file（带文件名）
  const read = (file: File) => new Promise<string>(resolve => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })
  const parts = await Promise.all(files.map(async file => file.type.startsWith('image/')
    ? { type: 'image' as const, image: await read(file), mediaType: file.type }
    : { type: 'file' as const, data: await read(file), mediaType: file.type || 'application/octet-stream', filename: file.name }))
  return text ? [...parts, { type: 'text' as const, text }] : parts   // 有文字就排在附件后面
}

async function send(text = '', files: File[] = [], cut?: string) {
  if (state.running) return
  const input = text || files.length ? await pack(text, files) : undefined
  try {
    await API.send({ input, cut })
  } catch (error) {
    state.fault = error instanceof Error ? error.message : String(error)
  }
}

export const Agent = {
  state,
  receive,
  push: undefined as Push | undefined,
  send,
  continue: () => send(),
  resend: (messageId: string, text: string) => send(text, [], messageId),
  // 压缩：运行中不给按；失败把原因写进 fault 显示在对话流末尾
  compact: () => state.running
    ? undefined
    : API.compact().catch(error => { state.fault = error instanceof Error ? error.message : String(error) }),
  async stop() {
    if (!state.running) return                                  // 没在跑就没什么好停
    await API.stop()
  },
  async configure(patch: { model?: string; effort?: string }) {
    Object.assign(state, patch)                                  // 先改本地，界面立即响应
    const efforts = state.models.find(model => model.id === state.model)?.efforts
    // 原强度不在新模型的档位里：落回中间档，不猜高低
    if (!efforts?.includes(state.effort ?? '')) state.effort = efforts?.[Math.floor(efforts.length / 2)]
    await API.configure({ model: state.model, effort: state.effort })
  },
  connect(id = 'main') {
    disconnect?.()
    disconnect = API.connect(id, apply, receive, push)
  },
}
