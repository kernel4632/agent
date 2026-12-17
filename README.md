# Agent 基座

一个 agent 基座：默认只是 [agent-core](https://www.npmjs.com/package/@kernel4632/agent-core) 外面包一层单会话聊天界面。
别的能力（多会话、MCP、权限、设置页……）全部做成模组，放进 `mods/`。加几个模组，它就变成另一个 agent 产品。

## 目录

```text
backend/     后端：把 agent-core 包成网页服务（单会话）
frontend/    前端：Vue 聊天界面（单会话）
mods/        模组，一个文件夹一个
start.ts     启动器：加载模组，打开软件窗口
```

后端和前端**不知道模组存在**，里面没有一行为模组写的代码，就按最简单的方式写。
全项目只有启动器 `start.ts` 知道模组。

## 启动

```sh
bun install
cp config.example.json config.json   # 填上模型地址和密钥
bun start                            # 构建前端 → 加载模组 → 起服务 → 打开软件窗口
bun run dev                          # 开发：前端热更新，后端改了自动重启
bun test                             # 不联网的端到端测试
```

`bun start` 用 Edge 的 `--app` 模式打开一个没有地址栏的窗口，看起来就是桌面软件。
环境变量：`PORT`（默认 3000）、`DEV_PORT`（默认 5173）、`AGENT_CONFIG`（配置文件路径）、`NO_WINDOW=1`（不开窗口）。

## 模组怎么写

一个模组就是 `mods/<名字>/` 文件夹，写起来就像这些代码本来就写在基座里：

```text
mods/clock/
  mod.json             { "requires": [] }   依赖哪些模组，决定加载顺序
  package.json         自己的依赖库，bun install 时一起装
  backend.ts           直接改后端
  frontend/index.ts    直接改前端
  frontend/Clock.vue   普通 Vue 组件
```

### 改后端

后端导出一个普通对象 `app`。模组 `import` 它，直接改字段：

```ts
import { app } from 'backend'

app.tools.push({ name: 'now', description: '查时间', parameters: { type: 'object', properties: {} }, run: () => new Date().toString() })
app.routes.set('GET /api/clock', () => Response.json({ now: Date.now() }))

// 换掉一个函数：先存下原来的，新函数里再调用它
const onEvent = app.onEvent
app.onEvent = event => {
    if (event.type === 'before-ask') event.inject('额外告诉模型的话')
    return onEvent(event)
}
```

`app` 上有：`agent`（agent-core 实例）、`tools`、`routes`、`config`、`running`、`ask()`、`onEvent()`、`serve()`。

### 改前端

前端导出两个响应式对象。模组 `import` 它们，直接改：

```ts
import { ui, chat } from 'frontend'
import Clock from './Clock.vue'

ui.header.push(Clock)     // 顶栏右侧
ui.aside.push(Panel)      // 右侧栏（为空时不显示）
chat.history              // 这一个会话的消息，chat.send() / chat.stop()
```

组件就是普通 Vue 组件，可以用模组自己装的组件库。

### 依赖和开关

- 自己的库写在模组的 `package.json` 里，根目录 `bun install` 一起装好。
- 依赖别的模组：`mod.json` 写 `"requires": ["别的模组"]`，启动器先加载它。缺了或循环依赖会直接报错。
- 关掉模组：`config.json` 写 `"disabled": ["模组名"]`，重启后生效。

### 两个模组换了同一个函数

后加载的套在外层：`后加载的 → 先加载的 → 原来的`。只要每层都调用前一个函数，所有模组都生效。
如果有一层忘了调用，里面那层会悄悄失效。启动器会打印谁换了什么，出现「前面已有」时要检查：

```text
[mods] clock  换了 app.onEvent
[mods] memory 换了 app.onEvent（前面已有 clock）
```

### 生效方式

| 改了什么 | 怎么生效 |
| --- | --- |
| 模组的 `.vue` 组件 | `bun run dev` 下立刻热更新，页面不刷新 |
| 模组的 `frontend/index.ts` | 自动刷新整页 |
| 后端或模组的 `backend.ts` | 后端自动重启 |
| 开关模组 | 重启后生效，运行中不能撤销 |

### 别的语言

前端只能是 JS / TS。后端模组的 `backend.ts` 可以起一个别的语言写的程序，自己和它通信，再把结果包成工具或接口放进 `app`。

## 接口

| 接口 | 作用 |
| --- | --- |
| `GET /api/events` | 推送：agent-core 的每个事件，加上 `{ type: 'running', running }` |
| `GET /api/history` | 当前会话的历史和是否在回复 |
| `POST /api/send` | `{ text }` 发一条消息；正在回复时返回 409 |
| `POST /api/stop` | 停止回复 |

模组用 `app.routes.set('方法 路径', 处理函数)` 加接口。其余路径返回构建好的前端页面。
