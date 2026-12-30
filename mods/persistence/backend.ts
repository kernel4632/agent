/*
持久化存储与恢复：把 agent-core 的 history 存到磁盘，重启后注回 agent。

模组不 import 主体：加载器 import 本文件后把 app 递进来，调 setup(app)。
App 类型走相对路径 type-only 导入——运行时被擦除，不产生包依赖，模组文件照样可以拷到任何地方。

- 存：message（history 追加）和 compact-end（压缩重写 history）事件之后写盘，
  先写临时文件再改名，防止写一半损坏。
- 恢复：原 apply 跑完，agent 存在且 history 还空着时，把磁盘历史注进去。
- 文件：默认 AGENT_HOME（没设就是 ~/.agent）下的 history.json，config.json 的 persistence.file 可换路径。
*/

import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { App } from '../../backend/app'

// agent-core 的 Message 类型从 App 上取。
type Message = NonNullable<App['agent']>['history'][number]

export function setup(app: App) {
    // 存储路径：config.json 的 persistence.file 可换，默认 AGENT_HOME（没设就是 ~/.agent）下的 history.json。
    const file: string = app.config.persistence?.file ?? join(process.env.AGENT_HOME ?? join(homedir(), '.agent'), 'history.json')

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
}
