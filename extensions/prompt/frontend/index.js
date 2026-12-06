/*
系统提示词：设置页「模型与服务」里的一个分类，地址 #/settings/prompt。
字段表由后端登记（settings.forms），渲染复用 settings 扩展挂进共享组件表的 Form，不跨扩展 import。
*/
import { TextAlignLeftIcon } from '@hugeicons/core-free-icons'

/** @param {import('agent-extension').App} app */
export default app => {
    // settings 扩展启动后才把 Form 放进组件表；没有它（比如 settings 被关掉）就不登记分类页。
    const Form = app.shared.Components.SettingsForm
    if (!Form) return
    app.shell?.pages.add({
        id: 'prompt',
        parent: 'settings',
        group: '模型与服务',
        order: 40,
        tone: 'tertiary',
        icon: TextAlignLeftIcon,
        title: '系统提示词',
        description: '设置全局助手行为和回复风格',
        component: Form,
        ids: ['prompt'],
    })
}
