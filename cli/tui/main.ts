/*
TUI 入口：启动器（load/run.ts 的 tui 模式）把本目录构建成 node 文件后运行，后端地址由 AGENT_BASE 传入。
也可以直接跑：bun cli/tui/main.ts（地址从 config.json 推，后端要自己先起好）。
*/
import { createApp } from '@vue-tui/runtime'
import { connect } from 'frontend/stream'
import App from './App.vue'
import { base } from './base'

connect(base) // SSE：snapshot 整份替换，之后增量，断了自动重连（和网页同一份逻辑）
createApp(App).mount({ mode: 'fullscreen', exitOnCtrlC: true })
