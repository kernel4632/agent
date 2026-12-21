/*
入口 + CLI：全项目唯一直接跑的文件。四种模式：

    bun load/run.ts              web：构建网页 → 加载模组 → 起服务 → 用默认浏览器打开
    bun load/run.ts serve        serve：同上，但不打开浏览器，部署到服务器用
    bun load/run.ts backend      backend：只起后端，不构建网页（dev 内部用）
    bun load/run.ts dev          dev：网页热更新（Vite），后端改了自动重启
    --port 8080                  端口，只管这次启动，不写进配置
    --hostname 127.0.0.1         监听地址，只管这次启动；默认 0.0.0.0，谁都能连

配置文件默认在 ~/.agent/config.json，环境变量 AGENT_CONFIG 可以换路径（见 backend/config.ts）。
模组 = mods/<名字>/ 文件夹：mod.json 决定加载顺序，backend.ts 改后端，config.ts 是设置项说明，frontend/ 改前端。
config.json 里写 "disabled": ["模组名"] 可以关掉模组（重启后生效）。
*/

import { join } from 'node:path'
import { parseArgs } from 'node:util'
import open from 'open'
import { read } from '../backend/config'
import { loadBackend, root } from './mods'
import { viteConfig } from './web'

// 把服务起起来：import 后端的 app → 加载模组（让它们先改 app）→ 挂路由、开始监听。
async function start(port: number, hostname: string) {
    const { app } = await import('../backend/app.ts')
    await loadBackend(app)
    app.serve(port, hostname)
}

if (import.meta.main) {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: { port: { type: 'string' }, hostname: { type: 'string' } },
    })
    const mode = positionals[0] ?? 'web'
    const server = read().server // 端口和监听地址：--port / --hostname 优先，否则用配置里的
    const port = Number(values.port ?? server.port)
    const hostname = values.hostname ?? server.hostname
    const url = `http://127.0.0.1:${port}`
    if (mode === 'backend') await start(port, hostname)
    else if (mode === 'dev') {
        // dev：后端单独一个进程（--watch 改了自动重启），网页由 Vite 提供热更新，/api 代理给后端。
        Bun.spawn(
            ['bun', '--watch', join(root, 'load', 'run.ts'), 'backend', `--port=${port}`, `--hostname=${hostname}`],
            { stdout: 'inherit', stderr: 'inherit' },
        )
        const { createServer } = await import('vite')
        const vite = await createServer({
            ...(await viteConfig()),
            server: { host: hostname, port: server.devPort, strictPort: true, proxy: { '/api': url } },
        })
        await vite.listen()
        vite.printUrls()
        await open(`http://127.0.0.1:${server.devPort}`)
    } else {
        const { build } = await import('vite')
        await build(await viteConfig()) // web / serve：先构建网页到 frontend/dist
        await start(port, hostname)
        console.log(`[run] ${url}（监听 ${hostname}:${port}）`)
        if (mode === 'web') await open(url)
    }
}
