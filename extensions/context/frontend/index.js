/*
上下文：设置页「模型与服务」里的一个分类，地址 #/settings/context。
字段表由后端登记（settings.forms），渲染复用 settings 扩展挂进共享组件表的 Form，不跨扩展 import。
*/
import { ChartHistogramIcon } from '@hugeicons/core-free-icons'

/** @param {import('agent-extension').App} app */
export default app => {
    // settings 扩展启动后才把 Form 放进组件表；没有它（比如 settings 被关掉）就不登记分类页。
    const Form = app.shared.Components.SettingsForm
    if (!Form) return
    app.shell?.pages.add({
        id: 'context',
        parent: 'settings',
        group: '模型与服务',
        order: 30,
        tone: 'tertiary',
        icon: ChartHistogramIcon,
        title: '上下文',
        description: '自动压缩阈值和压缩后保留的原文',
        component: Form,
        ids: ['context'],
    })
}
