/*
启动：登记组件表 → （演示模式换数据源）→ 读界面偏好 → 连上推送通道 → 加载扩展 → 挂 App。
组件只从组件表里取，所以登记必须在挂载前；扩展加载在登记之后，它们改的是登记好的表项。
地址带 ?demo 时用本地回放代替后端（demo.ts），接真后端时删掉那一行即可。
扩展前端把 Vue 留成外部引用，这里放到全局，打包后的脚本用 globalThis.__agentVue__ 取。
Icon 也进组件表：扩展从 @hugeicons/core-free-icons 取图标数据，再用 app.shared.Components.Icon 画，线宽和对话页一致。
界面偏好（config.appearance）在挂载前先取一次，避免先用默认主题再闪一下；数据流见 preferences.ts。
*/

import * as Vue from 'vue'
import { createApp, h } from 'vue'
import * as kima from '@kernel4632/kima'
import '@kernel4632/kima/style.css'
import './theme.css'
import App from './App.vue'
import { Agent } from './Agent'
import { API } from './api'
import { Components, Extension } from './Extension'
import { installPreferences } from './preferences'
import { loadDevExtensions } from './dev-extensions'
import History, { History as Grouping } from './components/History.vue'   // Grouping：History.group 纯函数，扩展经 shared.History patch 它
import UserMessage from './components/UserMessage.vue'
import AssistantMessage from './components/AssistantMessage.vue'
import CodeBlock from './components/CodeBlock.vue'
import Thinking from './components/Thinking.vue'
import ToolCall from './components/ToolCall.vue'
import Process from './components/Process.vue'
import RequestStatus from './components/RequestStatus.vue'
import ErrorMessage from './components/ErrorMessage.vue'
import CompactMessage from './components/CompactMessage.vue'
import Composer from './components/Composer.vue'
import Stats from './components/Stats.vue'
import Icon from './components/Icon.vue'

;(globalThis as any).__agentVue__ = Vue
Extension.register({
  App, History, UserMessage, AssistantMessage, CodeBlock, Thinking, ToolCall,
  Process, RequestStatus, ErrorMessage, CompactMessage, Composer, Stats, Icon,
})
const params = new URLSearchParams(location.search)
const demo = params.has('demo')
// 开发模式 ?ext=a,b：把列出的扩展前端换成源码直载（见 dev-extensions.ts）。后端仍要跑着，数据接口不换。
const dev = params.get('ext')?.split(',').map(name => name.trim()).filter(Boolean)
const shared: Record<string, unknown> = { Agent, API, History: Grouping, Components }
if (demo) await import('./demo')
Agent.push = Extension.dispatch                          // 后端扩展推送（ctx.push）经 Agent.push 转给各扩展登记的 app.on 监听
// 读一次界面偏好（主题、圆角、密度、动效、强调色、工具过程展开）；演示模式没有后端，安静地用默认值。
await installPreferences()
if (demo) Agent.connect('main')
if (dev) await loadDevExtensions(dev, shared)        // 开发模式：从源码加载列出的扩展（HMR + Volar）；生产构建里这条分支被树摇掉
else await Extension.load(shared)
if (!demo && !shared.shell) Agent.connect('main')       // 没有壳扩展时没人替页面连会话，这里兜底连 main，底栏才有状态可显示（壳已删，恒走这里）
// kima 组件全部登记成全局组件，扩展前端用 resolveDynamicComponent 按名字取用。
// 这与 vue 外置同一架构——扩展自己不用 import kima，Bundle 也不需要认识它。
const app = createApp({ render: () => h(Components.App) })
for (const [name, component] of Object.entries(kima)) if (name.startsWith('Kima')) app.component(name, component)
app.mount('#app')
