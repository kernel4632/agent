/*
TUI 入口：启动器（load/run.ts 的 tui 模式）把本目录构建成 node 文件后运行，后端地址由 AGENT_BASE 传入。
也可以直接跑：bun cli/tui/src/main.ts（地址从 config.json 推，后端要自己先起好）。

各模组的 tui/index.ts 由构建期注入（cli/tui/build.ts 的 tuiModsPlugin 把它们的 import prepend 到本文件前面），
模组在 import 时往 tui 槽位 push 组件，排在最前保证挂载前槽位已填好。
*/
import { createApp } from 'vue-termui'
import { connect } from 'frontend/stream'
import App from './App.vue'
import { base } from './base'

connect(base) // SSE：snapshot 整份替换，之后增量，断了自动重连（和网页同一份逻辑）
// OpenTUI 的原生输入解析器：Windows 上默认 stdin 解析器把 CJK 的 3 字节 UTF-8 拆到两次读取、20ms 就把半截刷出去，
// 导致中文丢字、IME 提交不进输入框（opencode#61227 / #14761）。0.9.19 的 CliRendererConfig 没有 experimental_nativeInput
// 选项，用环境变量 OTUI_NATIVE_INPUT_PARSER=1 开原生解析器。必须在 createApp 之前设好。
process.env.OTUI_NATIVE_INPUT_PARSER = '1'
const app = await createApp(App, null, { exitOnCtrlC: true })
app.mount()
await app.waitUntilExit()
