/*
持久化存储与恢复：把 agent-core 的 history 存到磁盘，重启后注回 agent。

- 存：包住 app.onEvent——message（history 追加）和 compact-end（压缩重写 history）之后写盘，
  先写临时文件再改名，防止写一半损坏。
- 恢复：包住 app.apply——原 apply 跑完，agent 存在且 history 还空着时，把磁盘历史注进去。
- 文件：默认 config.json 同目录的 history.json（跟着 AGENT_CONFIG 走），config.json 的 persistence.file 可换路径。
*/

import { dirname, join } from 'node:path'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { app } from 'backend'
import { path as configPath } from 'backend/config'

// agent-core 的 Message 类型从 app.agent 上取，模组不用依赖 agent-core 包。
type Message = NonNullable<typeof app.agent>['history'][number]

// 存储路径：config.json 的 persistence.file 可换，默认 config.json 同目录的 history.json。
const file: string = app.config.persistence?.file ?? join(dirname(configPath), 'history.json')

// 读盘：文件没有或坏了都当空历史，不拦启动。
function load(): Message[] {
    if (!existsSync(file)) return []
    try {
        const history: unknown = JSON.parse(readFileSync(file, 'utf8'))
        return Array.isArray(history) ? (history as Message[]) : []
    } catch {
        return []
    }
}

// 磁盘历史：启动时读一次，之后每次写盘同步更新，恢复时注回 agent。
let saved = load()

// 写盘：临时文件 + 改名，原子替换。
function save() {
    if (!app.agent) return
    saved = app.agent.history
    writeFileSync(`${file}.tmp`, JSON.stringify(saved, null, 2))
    renameSync(`${file}.tmp`, file)
}

// 恢复：原 apply 之后，agent 有了且历史还空着，注入磁盘历史。
const apply = app.apply
app.apply = config => {
    apply(config)
    if (app.agent && app.agent.history.length === 0 && saved.length > 0) app.agent.history = saved
}

// 存：history 会变的事件（追加 message、压缩重写）之后写盘。
const onEvent = app.onEvent
app.onEvent = event => {
    const result = onEvent(event)
    if (event.type === 'message' || event.type === 'compact-end') save()
    return result
}
