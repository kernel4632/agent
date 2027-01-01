/*
入口 + CLI：全项目唯一直接跑的文件。七种模式：

    bun load/run.ts              web：构建网页 → 加载模组 → 起服务 → 用默认浏览器打开
    bun load/run.ts serve        serve：同上，但不打开浏览器，部署到服务器用
    bun load/run.ts backend      backend：只起后端，不构建网页（dev 内部用）
    bun load/run.ts dev          dev：网页热更新（Vite），后端改了自动重启
    bun load/run.ts run "问题"   run：一次性——问一句、流式打印答案、退出（问题也可以从管道输进来）
    bun load/run.ts tui          tui：终端里的全屏聊天界面（vue-termui，见 cli/tui/）
    bun load/run.ts tui-dev      tui-dev：同 tui，但走 Vite 开发服务器——改 SFC 界面立刻热更新，不用重新构建
    --port 8080                  端口，只管这次启动，不写进配置
    --hostname 127.0.0.1         监听地址，只管这次启动；默认 0.0.0.0，谁都能连

run / tui 会先智能判断后端：配置的端口上有服务就直接连上去（和网页同一个会话、同一份历史）；
没有就在本进程把后端带起来（import app → 加载模组 → serve），tui 的子进程连它。

主目录默认 ~/.agent，环境变量 AGENT_HOME 可以换目录；config.json 就在主目录里（见 backend/config.ts）。
模组 = mods/<名字>/ 文件夹：backend.ts 改后端（导出 setup(app)），frontend/ 改前端（导出 setup(frontend)），mod.json 可选（requires 声明依赖）。
config.json 里写 "disabled": ["模组名"] 可以关掉模组（重启后生效）。
*/

import { join } from 'node:path'
import { parseArgs } from 'node:util'
import open from 'open'
import { read } from '../backend/config'
import { loadBackend, root } from './mods'
import { viteConfig } from './web'
import { buildTui } from '../cli/tui/build.ts'

export { buildTui }

// 把服务起起来：import 后端的 app → 加载模组（让它们先改 app）→ 挂路由、开始监听。
// hostname 可缺省（配置里没填），Elysia 用默认监听地址。
async function start(port: number, hostname: string | undefined) {
    const { app } = await import('../backend/app.ts')
    await loadBackend(app)
    app.serve(port, hostname)
}

// run / tui 的智能判断：端口上有服务在听就直接连（和网页同一个会话）；没有就在本进程把后端带起来。返回要连的地址。
async function ensureBackend(port: number, hostname: string | undefined) {
    const base = `http://127.0.0.1:${port}`
    const alive = await fetch(base, { signal: AbortSignal.timeout(500) }).then(
        () => true,
        () => false,
    )
    if (alive) return base
    const { app } = await import('../backend/app.ts')
    await loadBackend(app)
    await app.serve(port, hostname)
    return base
}

// 读全部 stdin（给 run 管道问题用）；终端里跑没有管道内容。
async function readStdin() {
    return process.stdin.isTTY ? '' : await Bun.stdin.text()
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
    } else if (mode === 'run') {
        // 一次性：问题从 args 来（没给就读管道），后端按需带起，答案打完退出。
        const text = (positionals.slice(1).join(' ') || (await readStdin())).trim()
        if (!text) {
            console.error('用法：bun start run "问题"，或者用管道把问题输进来')
            process.exit(1)
        }
        const base = await ensureBackend(port, hostname)
        const { runOnce } = await import('../cli/run.ts')
        process.exit(await runOnce(text, base))
    } else if (mode === 'tui') {
        const base = await ensureBackend(port, hostname)
        await buildTui()
        const child = Bun.spawn(['bun', join(root, 'cli', 'tui', 'dist', 'main.js')], {
            stdin: 'inherit', // TUI 要读键盘，stdin 必须接上终端
            stdout: 'inherit',
            stderr: 'inherit',
            env: { ...process.env, AGENT_BASE: base },
        })
        await child.exited
    } else if (mode === 'tui-dev') {
        // dev：Vite 开发服务器在进程内拉起 TUI（热更新），后端照常智能判断。
        const base = await ensureBackend(port, hostname)
        const { devTui } = await import('../cli/tui/build.ts')
        await devTui(base)
    } else {
        const { build } = await import('vite')
        await build(await viteConfig()) // web / serve：先构建网页到 frontend/dist
        await start(port, hostname)
        console.log(`[run] ${url}（监听 ${hostname}:${port}）`)
        if (mode === 'web') await open(url)
    }
}
