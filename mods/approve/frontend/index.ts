/*
工具审批模组的前端：包住 chat.receive 维护一份待审批列表，
把审批卡片组件填进 ui.approvals（基座渲染在输入岛上方）。
approve:request 加一张卡，approve:resolved 按 toolCallId 移除；刷新后 tail 重放会把列表重建出来。
*/

import { reactive } from 'vue'
import { chat, ui } from 'frontend'
import Approvals from './Approvals.vue'

export interface Approval {
    toolCallId: string
    toolName: string
    input?: unknown
}

// 等用户决定的审批卡片，Approvals.vue 照着渲染。
export const approvals = reactive<Approval[]>([])

const receive = chat.receive
chat.receive = event => {
    if (event.type === 'approve:request') {
        // 刷新后 tail 重放可能把同一条请求再送来一次：已经有了就不重复加。
        if (!approvals.some(item => item.toolCallId === event.toolCallId))
            approvals.push({ toolCallId: event.toolCallId, toolName: event.toolName, input: event.input })
    } else if (event.type === 'approve:resolved') {
        const index = approvals.findIndex(item => item.toolCallId === event.toolCallId)
        if (index !== -1) approvals.splice(index, 1)
    }
    return receive(event)
}

ui.approvals.push(Approvals)
