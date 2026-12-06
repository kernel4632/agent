/*
History.group 纯函数实现：把 agent-core 的历史消息与实时状态排成界面渲染条目。
独立为纯 TS 模块以便前端单元测试直接导入，History.vue 对外仍保持相同导出。
*/

import type { CompactMessage, ErrorMessage, Message, RequestRecord } from '@kernel4632/agent-core'
import type { Agent, Live, LivePart } from './Agent'

export type ToolState = 'writing' | 'waiting' | 'running' | 'done' | 'failed' | 'denied' | 'cancelled'
export type Step =
  | {
      kind: 'request'; key: string
      request?: RequestRecord; compact?: boolean; live?: Live
      errors?: ErrorMessage[]; retry?: { attempt: number; until: number }
    }
  | { kind: 'thinking'; key: string; text: string; live: boolean }
  | {
      kind: 'tool'; key: string; name: string; input: unknown
      raw?: string; output?: any; log?: string; state: ToolState
    }
export type Item =
  | { kind: 'user'; key: string; message: Message }
  | { kind: 'process'; key: string; steps: Step[]; live: boolean }
  | { kind: 'assistant'; key: string; text: string; live: boolean }
  | { kind: 'error'; key: string; errors: ErrorMessage[]; text?: string; stopped?: boolean }
  | { kind: 'compact'; key: string; message?: CompactMessage; reason?: string; text?: string }

const LIVE: ToolState[] = ['writing', 'waiting', 'running']   // 还没结束的三种工具状态
// 这个步骤还占不占着「进行中」：请求看 live/重试，思考看 live，工具看三种运行态
const busy = (step: Step) => step.kind === 'request'
  ? Boolean(step.live || step.retry)
  : step.kind === 'thinking'
    ? step.live
    : LIVE.includes(step.state)

export function group(state: typeof Agent.state): Item[] {
  const items: Item[] = []
  const outputs = new Map<string, any>()
  // 先把所有工具结果按调用 id 收进表：工具片段和落盘的调用都从这里取输出。
  for (const message of state.history) {
    if (message.role !== 'tool') continue
    for (const part of message.content) {
      if (part.type === 'tool-result') outputs.set(part.toolCallId, part.output)
    }
  }
  let steps: Step[] = []                                     // 攒着「模型没说话」的过程片段
  const flush = () => {                                      // 攒满一段就作为 Process 交出去
    if (steps.length) items.push({ kind: 'process', key: steps[0]!.key, steps, live: steps.some(busy) })
    steps = []
  }
  // 一个工具调用现在的状态：有结果是三种终态之一；在 runs 表里是运行中；会话还在跑是等待；都没有就是被取消。
  const settled = (id: string): ToolState => {
    const output = outputs.get(id)
    if (output) {
      if (output.type === 'execution-denied') return 'denied'
      return String(output.type).startsWith('error') ? 'failed' : 'done'
    }
    return id in state.runs ? 'running' : state.running ? 'waiting' : 'cancelled'
  }
  // 一条消息（或正在生成的那条）的内容块：思考、工具进 Process，正文打断 Process 单独成段。
  const add = (parts: (LivePart | any)[], key: string, live: boolean) => parts.forEach((part, index) => {
    const at = `${key}-${index}`                             // 片段在消息内的位置，做 key
    const last = live && index === parts.length - 1          // 是不是正在写的最后一块
    if (part.type === 'reasoning' && part.text.trim()) steps.push({ kind: 'thinking', key: at, text: part.text, live: last })
    if (part.type === 'text' && part.text.trim()) {
      flush()                                                // 正文打断过程：先交出攒的 Process
      items.push({ kind: 'assistant', key: at, text: part.text, live: last })
    }
    if (part.type === 'tool-call') {
      // 生成中：参数还在流式写（raw 是原始 JSON 文本）；落盘后：结构化 input + 结果
      steps.push(live
        ? {
            kind: 'tool', key: part.toolCallId, name: part.toolName,
            input: part.call?.input, raw: part.input,
            state: part.call ? 'waiting' : 'writing',
          }
        : {
            kind: 'tool', key: part.toolCallId, name: part.toolName,
            input: part.input, output: outputs.get(part.toolCallId),
            log: state.runs[part.toolCallId], state: settled(part.toolCallId),
          })
    }
  })

  for (const message of state.history) {
    const tail = steps.at(-1)                                // 过程片段的末尾（重试报错挂靠它）
    if (message.role === 'user') {
      flush()
      items.push({ kind: 'user', key: message.id, message })
    }
    if (message.role === 'assistant') {
      // 请求条以发起时间做 key：同一消息里内容块挂在消息 key 下
      const key = message.request ? `r${message.request.start}` : message.id
      steps.push({ kind: 'request', key, request: message.request })
      add(typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content, key, false)
    }
    if (message.role === 'error') {
      const retried = tail?.kind === 'request' && tail.errors ? tail.errors : []       // 之前攒下的重试报错
      if ((message.request as { final?: boolean } | undefined)?.final) {
        // 最终失败：把攒着的重试请求条收掉，连同这条合成一条 ErrorMessage
        if (retried.length) steps.pop()
        flush()
        items.push({ kind: 'error', key: message.id, errors: [...retried, message] })
      } else if (retried.length) {
        retried.push(message)                                // 还会重试：挂到末尾的请求条上
      } else {
        steps.push({ kind: 'request', key: message.id, errors: [message] })           // 第一次失败：开请求条攒着
      }
    }
    if (message.role === 'compact') {
      // 压缩总结消息：它自己的请求条（如果有）也收进过程
      if (message.request) {
        steps.push({ kind: 'request', key: `r${message.request.start}`, request: message.request, compact: true })
      }
      flush()
      items.push({ kind: 'compact', key: message.id, message })
    }
  }

  // 实时部分：等待重试、正在压缩、正在生成，只在对应事件真的到了才出现。
  const tail = steps.at(-1)
  if (state.retry && tail?.kind === 'request' && tail.errors) tail.retry = state.retry   // 倒计时挂到失败请求条上
  const live = state.live
  if (live) steps.push({ kind: 'request', key: `r${live.start}`, live })                 // 生成中的请求条
  if (state.compacting) {
    // 压缩进行中：总结边写边出现
    flush()
    const text = live?.parts.map(part => part.type === 'text' ? part.text : '').join('')
    items.push({ kind: 'compact', key: 'compacting', reason: state.compacting, text })
  } else if (live) {
    add(live.parts, `r${live.start}`, true)
  }
  flush()
  if (!state.running && state.stopped) items.push({ kind: 'error', key: 'stopped', errors: [], stopped: true })   // 停止提示
  if (state.fault) items.push({ kind: 'error', key: 'fault', errors: [], text: state.fault })                     // 发送失败的提示
  return items
}
