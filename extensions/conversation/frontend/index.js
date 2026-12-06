/*
对话：设置页「通用」里的一个分类，地址 #/settings/conversation。
字段表由后端登记（settings.forms），渲染复用 settings 扩展挂进组件表的 Form，不跨扩展 import。
偏好生效在宿主：Process.vue / ToolCall.vue 读 web/src/preferences.ts 的 preferences.autoExpandTools。
*/
import { Chatting01Icon } from '@hugeicons/core-free-icons'

/** @param {import('agent-extension').App} app */
export default app => {
    const Form = app.shared.Components.SettingsForm
    if (!Form) return
    app.shell?.pages.add({
        id: 'conversation',
        parent: 'settings',
        group: '通用',
        order: 20,
        tone: 'tertiary',
        icon: Chatting01Icon,
        title: '对话',
        description: '工具过程和回答的展开方式',
        component: Form,
        ids: ['conversation'],
    })
}
