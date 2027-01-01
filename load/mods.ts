/*
加载器：全项目唯一知道模组存在的地方。backend/ 和 frontend/ 都不知道模组。

    import { mods, loadBackend } from './mods'
    for (const mod of mods()) console.log(mod.name)    // 开着的模组，按加载顺序
    await loadBackend(app)                             // 依次 import 各模组的 backend.ts

- root               仓库根目录，run.ts 和 web.ts 共用，只有一个来源
- mods()             扫两处找开着的模组：项目的 mods/ 和主目录下的 mods/，同名以后者为准；
                     config.json 的 disabled 可关掉，按 requires 拓扑排序：被依赖的先加载；
                     缺依赖或循环依赖直接报错。mod.json 可选：有它就读 requires；
                     没它但有 backend.ts 或 frontend/index.ts 也算模组
- loadBackend(app)   依次 import 各模组的 backend.ts 并调用它导出的 setup(app)，对比前后字段打印「换了 app.xxx（前面已有 yyy）」，
                     方便发现两个模组互相挡住
- entry(dir, base)   在 dir 下按文件名找文件（先 .ts 后 .js），web.ts 也用它
*/

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { home, read } from '../backend/config'

export const root = join(import.meta.dir, '..') // 仓库根目录：load/ 的上一级
// 模组扫描的两处目录：项目的 mods/ 和主目录下的 mods/。
const modDirs = [join(root, 'mods'), join(home, 'mods')]

export interface Mod {
    name: string
    dir: string
    requires: string[]
}

// 在 dir 下按文件名找文件：先找 .ts，再找 .js。
export const entry = (dir: string, base: string) =>
    ['ts', 'js'].map(ext => join(dir, `${base}.${ext}`)).find(existsSync)
export const slash = (path: string) => path.replaceAll('\\', '/') // Windows 反斜杠换成正斜杠，写进网页的 import 里

// 用户关闭的能力连同依赖它的模组一起停用。真正缺失的依赖和循环依赖仍报错。
export function mods(): Mod[] {
    const disabled = new Set<string>(read().disabled ?? []) // config.json 里关掉的模组
    const found = new Map<string, Mod>()
    for (const modDir of modDirs) {
        for (const name of existsSync(modDir) ? readdirSync(modDir).sort() : []) {
            const dir = join(modDir, name)
            if (disabled.has(name)) continue
            // mod.json 可选：有它就读 requires；没它但有 backend.ts 或 frontend/index.ts 也算模组。
            const manifest = join(dir, 'mod.json')
            const hasEntry = entry(dir, 'backend') || entry(join(dir, 'frontend'), 'index')
            if (!existsSync(manifest) && !hasEntry) continue
            found.set(name, {
                name,
                dir,
                requires: existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).requires ?? [] : [],
            })
        }
    }
    const order: Mod[] = []
    const visiting = new Set<string>()
    const visit = (mod: Mod) => {
        if (disabled.has(mod.name) || order.includes(mod)) return
        if (visiting.has(mod.name)) throw new Error(`模组循环依赖：${mod.name}`)
        visiting.add(mod.name)
        for (const name of mod.requires) {
            if (disabled.has(name)) continue
            const need = found.get(name)
            if (!need) throw new Error(`模组 ${mod.name} 需要 ${name}，但它不存在`)
            visit(need)
        }
        visiting.delete(mod.name)
        // 依赖已全部排过，任何一个停用都会沿依赖链传递。
        if (mod.requires.some(name => disabled.has(name))) disabled.add(mod.name)
        else order.push(mod)
    }
    for (const mod of found.values()) visit(mod)
    return order
}

// 依次 import 每个模组的 backend.ts 并调用它的 setup(app)，并打印它换掉了 app 上的哪些函数，方便发现两个模组互相挡住。
export async function loadBackend(app: object) {
    const target = app as Record<string, unknown>
    const owners = new Map<string, string>() // 每个函数被哪个模组换过
    for (const mod of mods()) {
        const file = entry(mod.dir, 'backend')
        if (!file) continue
        const before = { ...target }
        const exported: { setup?: (app: object) => void } = await import(file)
        await exported.setup?.(app)
        for (const key of Object.keys(target)) {
            if (typeof target[key] !== 'function' || target[key] === before[key]) continue
            const earlier = owners.get(key)
            console.log(`[mods] ${mod.name} 换了 app.${key}${earlier ? `（前面已有 ${earlier}）` : ''}`)
            owners.set(key, earlier ? `${earlier}、${mod.name}` : mod.name)
        }
    }
}
