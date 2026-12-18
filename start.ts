/*
启动器：全项目唯一知道模组的地方。后端 backend/ 和前端 frontend/ 都不知道模组存在。用法照 opencode：

    bun start                 构建网页 → 加载模组 → 起服务 → 用默认浏览器打开（像 opencode web）
    bun start serve           同上，但不打开浏览器，部署到服务器用（像 opencode serve）
    bun run dev               开发：网页热更新（Vite），后端改了自动重启
    --port 8080               端口，只管这次启动，不写进配置
    --hostname 127.0.0.1      监听地址，只管这次启动；默认 0.0.0.0，谁都能连
(backend 是 dev 内部用的：只起后端，不构建网页。)

配置文件默认在 ~/.agent/config.json，环境变量 AGENT_CONFIG 可以换路径（见 backend/config.ts）。

模组 = mods/<名字>/ 文件夹：
    mod.json             { "requires": ["别的模组"] }，决定加载顺序
    backend.ts           启动器 import 它，它直接改 backend 的 app
    config.ts            设置项说明（可选）
    frontend/index.ts    打进网页，它直接改 frontend 的 ui
config.json 里写 "disabled": ["模组名"] 可以关掉模组（重启后生效）。

前端拿到一份模组清单：import { mods } from 'virtual:mods'，是 [{ name, config }]，按加载顺序，只含开着的模组。
*/

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import open from 'open'
import type { Plugin } from 'vite'
import { read } from './backend/config'

const root = import.meta.dir
const modsDir = join(root, 'mods')

export interface Mod { name: string, dir: string, requires: string[] }

const entry = (dir: string, base: string) => ['ts', 'js'].map(ext => join(dir, `${base}.${ext}`)).find(existsSync)
const slash = (path: string) => path.replaceAll('\\', '/')

// 读 mods/ 下开着的模组，按 requires 排出加载顺序：被依赖的先加载。缺依赖或循环依赖直接报错。
export function mods(): Mod[] {
    const disabled = new Set<string>(read().disabled)
    const found = new Map<string, Mod>()
    for (const name of existsSync(modsDir) ? readdirSync(modsDir).sort() : []) {
        const dir = join(modsDir, name)
        if (disabled.has(name) || !existsSync(join(dir, 'mod.json'))) continue
        found.set(name, { name, dir, requires: JSON.parse(readFileSync(join(dir, 'mod.json'), 'utf8')).requires ?? [] })
    }
    const order: Mod[] = []
    const visiting = new Set<string>()
    const visit = (mod: Mod) => {
        if (order.includes(mod)) return
        if (visiting.has(mod.name)) throw new Error(`模组循环依赖：${mod.name}`)
        visiting.add(mod.name)
        for (const name of mod.requires) {
            const need = found.get(name)
            if (!need) throw new Error(`模组 ${mod.name} 需要 ${name}，但它不存在或被关掉了`)
            visit(need)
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

// Vite 插件，两个虚拟模块：
// /@mods        把各模组的 frontend/index.ts 按顺序插进网页，排在前端自己的入口前面；
// virtual:mods  模组清单 [{ name, config }]，设置页用它找每个模组的设置项说明。
function modsPlugin(): Plugin {
    const scripts = '/@mods'
    const list = '\0virtual:mods'
    return {
        name: 'mods',
        resolveId: source => source === scripts ? scripts : source === 'virtual:mods' ? list : undefined,
        load(source) {
            if (source === scripts) return mods().map(mod => entry(join(mod.dir, 'frontend'), 'index')).filter(Boolean).map(file => `import ${JSON.stringify(slash(file!))}`).join('\n')
            if (source !== list) return
            const loaded = mods().map(mod => ({ name: mod.name, file: entry(mod.dir, 'config') }))
            const imports = loaded.map((mod, index) => mod.file ? `import config${index} from ${JSON.stringify(slash(mod.file))}` : '').join('\n')
            const items = loaded.map((mod, index) => `{ name: ${JSON.stringify(mod.name)}, config: ${mod.file ? `config${index}` : 'undefined'} }`).join(', ')
            return `${imports}\nexport const mods = [${items}]`
        },
        transformIndexHtml: {
            order: 'pre',                                     // 构建前插入，Vite 才会把它一起打包
            handler: () => [{ tag: 'script', attrs: { type: 'module', src: scripts }, injectTo: 'head' }],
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

async function serve(port: number, hostname: string) {
    const { app } = await import('./backend/main.ts')
    await loadBackend(app)
    app.serve(port, hostname)
}

if (import.meta.main) {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { port: { type: 'string' }, hostname: { type: 'string' } } })
    const mode = positionals[0] ?? 'web'
    const server = read().server
    const port = Number(values.port ?? server.port)
    const hostname = values.hostname ?? server.hostname
    const url = `http://127.0.0.1:${port}`
    if (mode === 'backend') await serve(port, hostname)
    else if (mode === 'dev') {
        const { createServer } = await import('vite')
        Bun.spawn(['bun', '--watch', join(root, 'start.ts'), 'backend', `--port=${port}`, `--hostname=${hostname}`], { stdout: 'inherit', stderr: 'inherit' })
        const vite = await createServer({ ...await viteConfig(), server: { host: hostname, port: server.devPort, strictPort: true, proxy: { '/api': url } } })
        await vite.listen()
        vite.printUrls()
        await open(`http://127.0.0.1:${server.devPort}`)
    } else {
        const { build } = await import('vite')
        await build(await viteConfig())
        await serve(port, hostname)
        console.log(`[start] ${url}（监听 ${hostname}:${port}）`)
        if (mode === 'web') await open(url)
    }
}
