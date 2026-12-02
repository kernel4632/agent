/*
权限：询问条和输入框排在同一列；规则是设置页里的「权限」分类，一行一个工具。
*/
import { defineComponent, h } from 'vue'
import { Shield01Icon } from '@hugeicons/core-free-icons'
import Ask from './Ask.vue'
import Rules from './Rules.vue'

/** @param {import('agent-extension').App} app */
export default app => {
    /** @typedef {{ requestId: string, call?: { toolName?: string, input?: unknown } }} AskItem */
    const { state } = app.shared.Agent
    /** @param {string} id */
    const remove = id => {
        const asks = /** @type {AskItem[]} */ (state.extras.permission ?? [])
        state.extras.permission = asks.filter(item => item.requestId !== id)
    }
    // 快照和实时推送用同一份列表；切换会话时，新快照会替换它。
    app.on('permission.ask', /** @param {AskItem} item */ item => {
        const asks = /** @type {AskItem[]} */ (state.extras.permission ?? [])
        state.extras.permission = [...asks.filter(ask => ask.requestId !== item.requestId), item]
    })
    app.on('permission.answered', /** @param {{ requestId: string }} item */ item => remove(item.requestId))
    app.components.wrap('Composer', Original => defineComponent({
        setup: () => () => [
            h(Ask, { app, asks: /** @type {AskItem[]} */ (state.extras.permission ?? []), onAnswered: remove }),
            h(Original),
        ],
    }))
    app.shell?.pages.add({ id: 'permission', parent: 'settings', group: '安全', order: 50, tone: 'warn', icon: Shield01Icon, title: '权限', description: '哪些工具直接执行、哪些先问你', component: Rules })
}
