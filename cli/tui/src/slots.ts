/*
TUI 的槽位：模组 push vue-termui 组件进来，App.vue 在对应位置渲染。
和网页前端的 ui.header / ui.aside（frontend/src/app.ts）一个套路，区别是组件用 vue-termui 的 Box / Text 写。

    import { tui } from 'cli'
    import MyBar from './MyBar.vue'
    tui.header.push(MyBar)
*/
import { shallowReactive, type Component } from 'vue-termui'

export const tui = {
    header: shallowReactive<Component[]>([]), // 顶栏：Agent + 模型名之后
    status: shallowReactive<Component[]>([]), // 状态行：状态文字之后
    messages: shallowReactive<Component[]>([]), // 消息区：消息和草稿之后
}
