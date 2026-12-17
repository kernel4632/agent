/*
启动器：全项目唯一知道模组的地方。后端 backend/ 和前端 frontend/ 都不知道模组存在。

    bun start            构建前端 → 加载模组 → 起服务 → 打开软件窗口
    bun run dev          前端热更新（Vite）+ 后端改了自动重启
    bun start.ts serve   只加载模组并起服务（dev 模式的后端子进程用它）

模组 = mods/<名字>/ 文件夹：
    mod.json             { "requires": ["别的模组"] }，决定加载顺序
    backend.ts           启动器 import 它，它直接改 backend 的 app
    frontend/index.ts    打进网页，它直接改 frontend 的 ui
config.json 里写 "disabled": ["模组名"] 可以关掉模组（重启后生效）。
*/

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const root = import.meta.dir
const modsDir = join(root, 'mods')
const port = Number(process.env.PORT ?? 3000)
const devPort = Number(process.env.DEV_PORT ?? 5173)

interface Mod { name: string, dir: string, requires: string[] }

const entry = (dir: string, base: string) => ['ts', 'js'].map(ext => join(dir, `${base}.${ext}`)).find(existsSync)

// 读 mods/ 下所有模组，按 requires 排出加载顺序：被依赖的先加载。缺依赖或循环依赖直接报错。
export function mods(): Mod[] {
    const configPath = process.env.AGENT_CONFIG ?? join(root, 'config.json')
    const disabled = new Set<string>(existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')).disabled ?? [] : [])
    const found = new Map<string, Mod>()
    for (const name of existsSync(modsDir) ? readdirSync(modsDir).sort() : []) {
        const dir = join(modsDir, name)
        if (disabled.has(name) || !existsSync(join(dir, 'mod.json'))) continue
        found.set(name, { name, dir, requires: JSON.parse(readFileSync(join(dir, 'mod.json'), 'utf8')).requires ?? [] })
    }
    const order: Mod[] = []
    const visiting = new Set<string>()
    const visit = (mod: Mod, from?: string) => {
        if (order.includes(mod)) return
        if (visiting.has(mod.name)) throw new Error(`模组循环依赖：${mod.name}`)
        visiting.add(mod.name)
        for (const name of mod.requires) {
            const need = found.get(name)
            if (!need) throw new Error(`模组 ${mod.name} 需要 ${name}，但它不存在或被关掉了`)
            visit(need, mod.name)
        }
        visiting.delete(mod.name)
        order.push(mod)
    }
    for (const mod of found.values()) visit(mod)
    return order
}

// 依次 import 每个模组的 backend.ts，并打印它换掉了 app 上的哪些函数，方便发现两个模组互相挡住。
export async function loadBackend(app: object) {
    const target = app as Record<string, unknown>
    const owners = new Map<string, string>()
    for (const mod of mods()) {
        const file = entry(mod.dir, 'backend')
        if (!file) continue
        const before = { ...target }
        await import(file)
        for (const key of Object.keys(target)) {
            if (typeof target[key] !== 'function' || target[key] === before[key]) continue
            const earlier = owners.get(key)
            console.log(`[mods] ${mod.name} 换了 app.${key}${earlier ? `（前面已有 ${earlier}）` : ''}`)
            owners.set(key, earlier ? `${earlier}、${mod.name}` : mod.name)
        }
    }
}

// Vite 插件：把各模组的 frontend/index.ts 按顺序插进网页，排在前端自己的入口前面。
function modsPlugin(): Plugin {
    const id = '/@mods'
    return {
        name: 'mods',
        resolveId: source => source === id ? id : undefined,
        load: source => source === id
            ? mods().map(mod => entry(join(mod.dir, 'frontend'), 'index')).filter(Boolean).map(file => `import ${JSON.stringify(file!.replaceAll('\\', '/'))}`).join('\n')
            : undefined,
        transformIndexHtml: {
            order: 'pre',                                     // 构建前插入，Vite 才会把它一起打包
            handler: () => [{ tag: 'script', attrs: { type: 'module', src: id }, injectTo: 'head' }],
        },
    }
}

export async function viteConfig() {
    const vue = (await import('@vitejs/plugin-vue')).default
    return {
        root: join(root, 'frontend'),
        plugins: [vue(), modsPlugin()],
        resolve: { dedupe: ['vue'] },
        logLevel: 'warn' as const,
    }
}

function openWindow(url: string) {
    if (process.env.NO_WINDOW) return console.log(`[start] ${url}`)
    const command = process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', 'msedge', `--app=${url}`]
        : process.platform === 'darwin' ? ['open', '-na', 'Microsoft Edge', '--args', `--app=${url}`] : ['xdg-open', url]
    Bun.spawn(command, { stdout: 'ignore', stderr: 'ignore' })
}

async function serve() {
    const { app } = await import('./backend/main.ts')
    await loadBackend(app)
    app.serve(port)
    console.log(`[start] 后端 http://127.0.0.1:${port}`)
}

if (import.meta.main) {
    const mode = process.argv[2] ?? 'start'
    if (mode === 'serve') await serve()
    else if (mode === 'dev') {
        const { createServer } = await import('vite')
        Bun.spawn(['bun', '--watch', join(root, 'start.ts'), 'serve'], { stdout: 'inherit', stderr: 'inherit', env: { ...process.env, PORT: String(port) } })
        const server = await createServer({ ...await viteConfig(), server: { host: '127.0.0.1', port: devPort, strictPort: true, proxy: { '/api': `http://127.0.0.1:${port}` } } })
        await server.listen()
        openWindow(`http://127.0.0.1:${devPort}`)
    } else {
        const { build } = await import('vite')
        await build(await viteConfig())
        await serve()
        openWindow(`http://127.0.0.1:${port}`)
    }
}
