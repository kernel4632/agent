/*
clock 模组的 TUI 部分：往 tui 顶栏槽位 push 一个时钟组件。
和网页的 frontend/index.ts（ui.header.push(Clock)）一个套路，组件是 vue-termui 的。
*/
import { tui } from 'cli'
import ClockBar from './ClockBar.vue'

tui.header.push(ClockBar)
