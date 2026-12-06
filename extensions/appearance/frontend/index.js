/*
外观：设置页「通用」里的一个分类，地址 #/settings/appearance。
字段表由后端登记（settings.forms），渲染复用 settings 扩展挂进组件表的 Form，不跨扩展 import。
偏好生效在宿主 web/src/preferences.ts：保存后 API.op 返回的新配置会立刻重放到根节点。
*/
import { PaintBrush01Icon } from '@hugeicons/core-free-icons'

/** @param {import('agent-extension').App} app */
export default app => {
    // settings 扩展启动后才把 Form 放进组件表；没有它（比如 settings 被关掉）就不登记分类页。
    const Form = app.shared.Components.SettingsForm
    if (!Form) return
    app.shell?.pages.add({
        id: 'appearance',
        parent: 'settings',
        group: '通用',
        order: 10,
        tone: 'accent',
        icon: PaintBrush01Icon,
        title: '外观',
        description: '主题、强调色、圆角、密度和动效',
        component: Form,
        ids: ['appearance'],
    })
}
