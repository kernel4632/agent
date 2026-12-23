# Agent 基座

[agent-core](https://www.npmjs.com/package/@kernel4632/agent-core) 的可视化调用和编辑器：默认就是 agent-core 外面包一层单会话聊天界面，顺便带模组功能。
**agent-core 发什么，网页就收到什么**，基座不在中间加工；要加工，由模组拦截。
别的能力（多会话、MCP、权限……）全部做成模组，放进 `mods/`。

## 目录

```text
load/         加载器：全项目唯一知道模组存在的地方
  run.ts        入口 + CLI：bun start / dev / backend / serve / run / tui，解析 --port --hostname，起服务
  mods.ts       mods() 扫描并排加载顺序，loadBackend() 依次 import 各模组的 backend.ts
  web.ts        Vite 配置：/@mods 虚拟脚本 + viteConfig()
backend/      后端：用 Elysia 把 agent-core 包成网页服务（单会话）
  app.ts        app 对象 + agent-core 桥 + 事件缓存（编号 / 补发）+ snapshot + serve
  api.ts        五个网页接口：/api/events（推送）、/api/send、/api/stop、/api/approve、其余路径给前端页面
  config.ts     config.json 的路径、读、写
frontend/     前端：Vue 聊天界面（单会话），网页和终端 TUI 共用同一份 chat 状态
  src/App.vue     聊天界面本体：消息、思考、工具、压缩、审批、输入框、发送/停止
  src/app.ts      chat、messageText、messageReasoning
  src/stream.ts   SSE 连接：snapshot 整份替换、tail 重放、事件喂给 chat.receive
  src/sse.ts      SSE 客户端：fetch + ReadableStream（浏览器和 Bun 都能跑），断线带编号重连
  src/main.ts     挂载 + connect()
cli/          终端客户端：一次性 CLI 和全屏 TUI，和 frontend 平级，复用同一份 chat 状态
  run.ts        runOnce()：发一条消息、流式打印答案、退出
  demo-tui.ts   演示启动器：带一个假模型起后端，再拉起 TUI
  tui/          vue-termui 全屏聊天界面（顶栏 / 消息区 / 输入行 / 状态行），模组可经 tui 槽位改它
    build.ts    buildTui() 打成单文件；devTui() Vite 开发服务器 + 终端内热更新
    src/        main.ts 入口、App.vue 界面本体、slots.ts 的 tui 槽位、base.ts 后端地址
mods/         模组，一个文件夹一个
  bridge/       跨语言桥：起任何语言的子进程，JSON 行通信
  clock/        示例：给模型加查时间工具，顶栏显示时间，带一个设置项
  settings/     设置页：可视化修改 config.json，自带「供应商 / 模型」管理
  model-picker/ 输入区选择模型，复用设置的选项与保存逻辑
  sessions/     多会话存盘、切换与元数据
  session-list/ 普通会话列表
  session-groups/ 日期分组和置顶
  session-hide/ 按期限隐藏会话
  session-actions/ 会话标题、新建、改名和删除操作
  session-tabs/ 顶部标签、预览、排序与重开
  session-home/ 没有打开会话时的首页
```

后端和前端**不知道模组存在**，里面没有一行为模组写的代码，就按最简单的方式写。
全项目只有加载器 `load/` 知道模组。

## 启动

用法照 opencode：

```sh
bun install
bun start                            # 像 opencode web：构建网页 → 加载模组 → 起服务 → 用默认浏览器打开
bun start serve                      # 像 opencode serve：同上，但不打开浏览器，部署到服务器用
bun start serve --port 8080          # 指定端口；--hostname 127.0.0.1 指定监听地址。只管这次启动，不写进配置
bun start run "问题"                 # 一次性：问一句、流式打印答案、退出（问题也可以从管道输进来：echo 问题 | bun start run）
bun start tui                        # 终端里的全屏聊天界面（vue-termui），像 opencode 的 TUI
bun start tui-dev                    # 同 tui，但走 Vite 开发服务器：改 TUI 的 SFC 界面立刻热更新
bun run dev                          # 开发：网页热更新，后端改了自动重启
bun test                             # 不联网的端到端测试
```

默认监听 `0.0.0.0`，任何机器都能连，基座不加任何限制。要密码就装登录模组。

### run / tui 怎么连后端（智能判断）

`run` 和 `tui` 启动时先看配置的端口上有没有服务在听：

- **有**（你已经 `bun start serve` 或 `bun start` 了）→ 直接连上去，和网页是同一个会话、同一份历史，网页和终端看到的是同一段对话。
- **没有** → 就在本进程把后端带起来（`import app → 加载模组 → serve`），`tui` 的子进程连它。所以 `bun start tui` 永远开箱即用，不用先记得去起服务。

`run` 是临时会话：答案打完进程就退，带起来的那个后端也跟着退（历史不存盘，本来进程一退就没了）。`tui` 活到退出为止。

TUI 的键鼠：`Enter` 发送、`Shift/Alt/Ctrl+Enter` 换行、`Esc` 打断正在跑的回复（空闲时清空输入）、`Ctrl+C` 退出、鼠标滚轮滚动消息区。开了鼠标追踪后终端原生的划词选择会失效（和 opencode 一样，要鼠标换滚动）。

## 配置文件

默认在用户目录的 `~/.agent/config.json`，环境变量 `AGENT_CONFIG` 可以换成别的路径（像 opencode 的 `OPENCODE_CONFIG`）。
agent-core 和每个模组各占一块，互不干扰。第一次启动没有它时，从项目里的 `config.example.json` 复制一份：

```json
{
  "core":     { "system": "你是一个助手。", "loop": { "idleRounds": 1 } },
  "server":   { "port": 3000, "hostname": "0.0.0.0", "devPort": 5173 },
  "settings": { "model": "openai/gpt-4o", "providers": [ ... ] },
  "clock":    { "format": "HH:mm" },
  "disabled": ["某个模组"]
}
```

- `core`：原样交给 agent-core 的 `Agent.create`。agent-core 的所有参数都能写在这里。
  基座的默认值写在 `config.example.json` 里，代码里不藏默认值：`loop.idleRounds` 是 1，模型答完一次就停（agent-core 自己默认是 3）。
- `server`：端口、监听地址、开发模式的网页端口，重启后生效；启动时的 `--port`、`--hostname` 优先。
- 其余每块的名字就是模组文件夹名，里面写什么由模组自己定。
- `disabled`：关掉的模组，重启后生效。

## 设置页

设置模组 `mods/settings` 在顶栏「更多」菜单中加入「设置」。分组在表单左边或上方，点「保存」整份写回 `config.json`，
再推一条 `settings:config` 给所有打开的网页。`core` 改了立即生效，模组的设置看模组自己怎么读（时钟模组改了格式立刻变）。

它自带「模型」分组，同时是写法示例：

- **供应商**是带模板的列表：添加时选「OpenAI 兼容 / Anthropic / Gemini」，按模板默认值复制一条，条目上记着 `template`。
- 每个供应商下的**模型**也是列表，上方有「获取模型列表」按钮：后端去问供应商的 `/models`，把没有的模型加进来。
  （必须后端问：浏览器直接问会被跨域拦住，还会把密钥露在网页里。）
- **当前模型**是下拉框，选项从已填的供应商和模型里算出来。选了以后，它的地址、密钥、协议覆盖 `core` 里的同名设置。

## 模组怎么写

一个模组就是 `mods/<名字>/` 文件夹，写起来就像这些代码本来就写在基座里：

```text
mods/clock/
  mod.json             { "requires": [] }   依赖哪些模组，决定加载顺序
  package.json         自己的依赖库，bun install 时一起装
  backend.ts           直接改后端
  config.ts            设置项说明（可选），设置页照着它画表单
  frontend/index.ts    直接改前端
  frontend/Clock.vue   普通 Vue 组件
  tui/index.ts         直接改 TUI（tui/ 目录带自己的 tsconfig.json，vue 别名和 TUI 构建一致）
```

### 改后端

后端导出一个普通对象 `app`。模组 `import` 它，直接改字段：

```ts
import { app } from 'backend'

app.http.get('/api/clock', () => ({ now: Date.now() })) // app.http 就是 Elysia 实例

// 换掉一个函数：先存下原来的，新函数里再调用它
const apply = app.apply
app.apply = config => {
    apply(config)
    if (app.agent) {
        app.agent.tools = [
            {
                name: 'now',
                description: '查时间',
                parameters: { type: 'object', properties: {} },
                run: () => new Date().toString(),
            },
        ]
    }
}

const onEvent = app.onEvent
app.onEvent = event => {
    if (event.type === 'before-ask') event.inject('额外告诉模型的话')
    return onEvent(event)
}
```

`app` 上有：`config`（整份 config.json）、`agent`（agent-core 实例，还没有模型时是 `null`）、`http`（Elysia）、
`run`（正在跑的那次 send 的编号，没在跑是 `null`）、
`stream`（推送缓存：编号、序号、tail、最近的推送、连着的网页）、
`approvals`（等待中的工具审批）、`apply()`（按 `config.core` 创建或更新 agent）、`approve()`（放行或拒绝审批）、
`clearApprovals()`（清掉所有等待中的审批）、
`ask()`（就是 `agent.send`）、`onEvent()`（agent-core 的每个事件先经过它）、`push()`（推一条事件给网页）、
`snapshot()`（第一次连上时给网页的完整状态）、`serve()`。

模组推自己的事件用 `app.push({ type: '模组名:事件名', ... })`，名字带上模组名，一看就知道不是 agent-core 发的。

**没有模型就不创建 agent。** 网页的发送按钮是灰的，输入框提示「请先选择模型」。
选好模型后才创建（推一条 `ready`）；之后换模型只更新配置，聊天记录留着。
后端不替 agent-core 做检查：硬发消息，`agent.send` 抛什么错就原样推给网页。

### 改前端

前端导出 `chat`、`messageText` 和 `messageReasoning`。模组 `import` 它们，直接改：

```ts
import { chat } from 'frontend'

chat.history // agent-core 的 history；chat.draft 正在写出的正文；chat.reasoning 正在写出的思考；
// chat.tools 正在跑的工具；chat.compact 正在压缩；chat.retry 重试信息；chat.warnings 警告；chat.approvals 等待审批；
// chat.answer 最后一次 send 的步数和用量；chat.run 正在跑的编号；chat.ready 有没有 agent

// 每条推送都经过 chat.receive，包住它处理自己的事件或拦截
const receive = chat.receive
chat.receive = event => {
    if (event.type === '模组名:事件名') {
        // 自己的事件
    }
    return receive(event)
}
```

组件就是普通 Vue 组件，可以用模组自己装的组件库。

### 设置项说明 config.ts

模组放一个 `config.ts`，设置页就多一个分组，值存在 `config.json` 里和模组同名的那块。用 TS 写，所以能带逻辑：

```ts
export default {
    label: '时钟',
    fields: {
        format: {
            type: 'select',
            label: '格式',
            default: 'HH:mm:ss',
            options: [{ value: 'HH:mm:ss' }, { value: 'HH:mm' }],
        },
    },
}
```

| 类型                         | 界面                       | 额外写法                                                             |
| ---------------------------- | -------------------------- | -------------------------------------------------------------------- |
| `string` / `secret` / `text` | 一行文字 / 密码 / 多行文字 | `default`                                                            |
| `number` / `boolean`         | 数字 / 开关                | `min` `max` `step`                                                   |
| `select`                     | 下拉框                     | `options` 可以是数组，也可以是函数（拿整份草稿算选项）               |
| `object`                     | 一组字段                   | `fields`                                                             |
| `list`                       | 可重复添加的条目           | `templates`（几种模板）、`actions`（列表上方的按钮，里面写任意逻辑） |
| `custom`                     | 自己写的 Vue 组件          | `component`，用 `v-model` 读写值                                     |

留空的项不写进文件，用默认值。类型定义见 `mods/settings/schema.ts`，别的模组用 `import type { Section } from 'mod-settings/schema'` 引用。

`Section<Shape>` 可以带类型参数：字段名必须是 `Shape` 里真有的。设置页里 agent-core 的那组设置就是 `Section<CoreConfig>`，agent-core 改了字段名，类型检查会报错。

### 依赖和开关

- 自己的库写在模组的 `package.json` 里，根目录 `bun install` 一起装好。
- import 别的模组：在 `package.json` 里写依赖，管 import 解析。比如 clock 模组写了 `"mod-settings": "workspace:*"`，才能 `import type { Section } from 'mod-settings/schema'`；要用 bridge 就写 `"mod-bridge": "workspace:*"`。
- 加载顺序：`mod.json` 写 `"requires": ["别的模组"]`，加载器先加载被依赖的模组。跨模组 import 还要声明工作区依赖。缺失或循环依赖会直接报错。
- 关闭一个模组时，加载器一并停用依赖它的模组，不改配置和已保存的数据。比如关闭 `session-groups` 仍能使用普通会话列表，关闭 `sessions` 则同时停用依赖多会话的功能。
- 关掉模组：`config.json` 写 `"disabled": ["模组名"]`，重启后生效。

### 两个模组换了同一个函数

后加载的套在外层：`后加载的 → 先加载的 → 原来的`。只要每层都调用前一个函数，所有模组都生效。
如果有一层忘了调用，里面那层会悄悄失效。加载器会打印谁换了什么，出现「前面已有」时要检查：

```text
[mods] clock    换了 app.onEvent
[mods] memory   换了 app.onEvent（前面已有 clock）
```

### 生效方式

| 改了什么                   | 怎么生效                               |
| -------------------------- | -------------------------------------- |
| 模组的 `.vue` 组件         | `bun run dev` 下立刻热更新，页面不刷新 |
| 模组的 `frontend/index.ts` | 自动刷新整页                           |
| 后端或模组的 `backend.ts`  | 后端自动重启，网页自己重连             |
| 开关模组                   | 重启后生效，运行中不能撤销             |

### 别的语言：bridge 桥

前端只能是 JS / TS；改 app / chat 的胶水也只能用 TS。重活（算法、训练、爬数据……）可以用任何语言写，
用 bridge 模组（`mods/bridge`）起子进程跑，两边只认 JSON 行：

```ts
import { spawn } from 'mod-bridge'

const { call, kill } = spawn(['python', 'main.py'], import.meta.dir) // 起子进程，cwd 是传的目录
const weather = await call('forecast', { city: '杭州' }) // 调子进程里的函数，拿返回值
```

`kill()` 是不要这个子进程了；宿主进程退出时子进程也会自动被带上，不会留孤儿。

一个 Python 模组长这样：

```text
mods/weather/
  mod.json             { "requires": ["bridge"] }   加载顺序：bridge 先加载
  package.json         "mod-bridge": "workspace:*"   import 解析：不写就 import 不到
  backend.ts           三行胶水：起子进程、把结果包成工具
  main.py              重活，任何语言都行
```

`backend.ts`：

```ts
import { app } from 'backend'
import { spawn } from 'mod-bridge'

const { call, kill } = spawn(['python', 'main.py'], import.meta.dir)
const tool = {
    name: 'forecast',
    description: '查天气',
    parameters: { type: 'object', properties: { city: { type: 'string' } } },
    run: args => call('forecast', args),
}
const apply = app.apply
app.apply = config => {
    apply(config)
    if (app.agent && !app.agent.tools.includes(tool)) app.agent.tools.push(tool)
}
```

`main.py` 做的事：从 stdin 每行读一个 JSON `{ id, name, args }`，算完往 stdout 写一行：
成功 `{ id, value }`（value 是返回值），失败 `{ id, error }`。桥只认 JSON 行，子进程用什么语言都一样。

## 接口和连接

| 接口                | 作用                                                               |
| ------------------- | ------------------------------------------------------------------ |
| `GET /api/events`   | 推送（SSE）。每条带编号；第一次连上先发一条 `snapshot`，之后发增量 |
| `POST /api/send`    | `{ text }` 调用 `agent.send`，马上返回 `{ run }`；结果从推送里来   |
| `POST /api/stop`    | 调用 `agent.stop()`，原样返回它的结果                              |
| `POST /api/approve` | `{ toolCallId, allow, reason? }` 对等待中的工具审批做决定          |

网页只收一条推送。**第一次打开**收一条 snapshot 整份替换，之后只收增量。每条推送都有编号，网页记下最后一个。

**断线重连**时网页带上这个编号（SSE 标准的 `Last-Event-ID` 请求头），后端只补发它之后漏掉的事件，不重发整份历史。后端在内存里留着最近 1 万条事件用来补发。
这样后端在远处服务器、网络很差时，断一下只补几条小事件，不用重新下载几百 KB 的聊天记录。

只有两种情况会重新发 snapshot：后端重启过（编号里的启动标记变了），或者断太久、漏的事件已经被挤出缓存。

推送的内容：

| 事件                  | 谁发的     | 内容                                                                                                      |
| --------------------- | ---------- | --------------------------------------------------------------------------------------------------------- |
| agent-core 的全部事件 | agent-core | 原样转发（`text-delta`、`message`、`tool-call`、`request-error`……）                                       |
| `send`                | 基座       | `{ run, text }`：调用了 `agent.send`                                                                      |
| `answer`              | 基座       | `{ run, answer }`：`agent.send` 返回了，`answer` 是 agent-core 原样的返回值                               |
| `error`               | 基座       | `{ run, error }`：`agent.send` 抛错了，`error` 是 agent-core 原样的错误（用户停止时 `kind` 是 `aborted`） |
| `ready`               | 基座       | 有了模型，agent 创建好了                                                                                  |
| `approval-done`       | 基座       | `{ toolCallId, allowed }`：某个工具审批已有结果                                                           |
| `模组名:事件名`       | 模组       | 模组自己定，比如设置模组的 `settings:config`                                                              |

agent-core 一个实例一次只跑一件事，新的 `send` 会先停掉上一次，所以 `send` / `answer` / `error` 都带编号 `run`，网页按编号认结束。

`tool-approve` 里的 `deny` 函数经 JSON 会丢；网页用 `POST /api/approve` 回答，后端调用 `deny()` 或放行。等待中的审批随 `snapshot` 一起发。

`snapshot` 只放 agent-core 的原始数据：`history`、`ready`、`run`、`approvals`，以及 `tail`——这次 send 里最后一条 `message` 之后的 agent-core 事件（history 里还没有的部分）。
回复到一半刷新时，网页把 `tail` 重放一遍，写到一半的回复就回来了。拼接文字只在网页里做，那是显示，不改数据。

模组用 `app.http.get / post / put(...)` 加接口。其余路径返回构建好的前端页面。
