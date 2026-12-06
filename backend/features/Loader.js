/*
扩展加载器：扫描项目 extensions/ 与 ~/.agents/extensions，按 requires 拓扑、再按 after 调整，
逐个执行 backend.js。依赖缺失、循环依赖或启动失败的，记下原因并撤掉已做改动，不挡住开机。
被依赖的扩展停用时，依赖它的跟着停。前端入口按需打包。
协议不做版本检查：本仓库的扩展跟基座同源发布，老协议扩展不存在。
*/

import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Extension } from './Extension.js'
import { Bundle } from './Bundle.js'
import { Store } from './Store.js'

const root = join(import.meta.dir, '../..')
const loaded = new Map()                                                 // name -> { name, folder, manifest, error?, frontend? }

async function exists(path) {
    try { await stat(path); return true } catch { return false }
}

async function scan(dir) {
    if (!await exists(dir)) return []
    const entries = []
    for (const name of await readdir(dir)) {
        const folder = join(dir, name)
        if (!(await stat(folder).catch(() => null))?.isDirectory()) continue
        if (!await exists(join(folder, 'manifest.json'))) continue
        const manifest = JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8'))
        entries.push({ name: manifest.name ?? name, version: manifest.version, manifest, folder })
    }
    return entries
}

/*
拓扑排序 + 依赖检查：
- requires 是硬边：指向候选集外的名字、或指向一个已失败的扩展，自己跟着失败（失败沿依赖链向上传播，报「缺少依赖 <那个名字>」）。
- after 是软边：对方不在候选集里就不算数，不挡启动。
- 剩下的节点跑 Kahn 拓扑；排不出去的就是环成员，同级按名字序稳定输出。
*/
function sort(entries) {
    const byName = new Map(entries.map(item => [item.name, item]))
    const fail = []
    const bad = new Map()                        // name -> 失败原因；在被依赖图里向上传播
    const dependents = new Map()                 // name -> requires 它的名字列表（传播失败用）
    const mark = (name, error) => { if (bad.has(name)) return false; bad.set(name, error); return true }

    // 先记 requires 反向边；指向候选集外的当场标坏。
    for (const item of entries) {
        for (const name of item.manifest.requires ?? []) {
            const list = dependents.get(name) ?? []
            list.push(item.name)
            dependents.set(name, list)
            if (!byName.has(name)) mark(item.name, `缺少依赖 ${name}`)
        }
    }
    // 坏节点的工作表传播：依赖坏节点的也坏，原因写它直接依赖的那个坏名字。
    const pending = [...bad.keys()]
    while (pending.length) {
        const name = pending.shift()
        for (const up of dependents.get(name) ?? []) if (mark(up, `缺少依赖 ${name}`)) pending.push(up)
    }
    for (const [name, error] of bad) fail.push({ ...byName.get(name), error })

    // 活着的节点按 requires + after（对方也在集合里）建图跑 Kahn。
    const degree = new Map()                     // 入度：还差几个上游没排完
    const unlocks = new Map()                    // 上游名 -> 它解锁的下游名列表
    for (const item of entries) if (!bad.has(item.name)) { degree.set(item.name, 0); unlocks.set(item.name, []) }
    // 建一条「down 等 up」的边：up 排完才轮到 down。
    const link = (down, up) => { unlocks.get(up).push(down); degree.set(down, degree.get(down) + 1) }
    for (const item of entries) {
        if (bad.has(item.name)) continue
        for (const name of item.manifest.requires ?? []) if (degree.has(name)) link(item.name, name)
        for (const name of item.manifest.after ?? []) if (degree.has(name)) link(item.name, name)
    }
    const ready = [...degree].filter(([, count]) => count === 0).map(([name]) => name).sort()
    const ordered = []
    while (ready.length) {
        const name = ready.shift()
        ordered.push(byName.get(name))
        for (const next of unlocks.get(name).sort()) {
            degree.set(next, degree.get(next) - 1)
            if (degree.get(next) === 0) ready.push(next), ready.sort()
        }
    }
    // 入度还挂着的不是缺依赖（那是传播解决的），只可能是环。
    for (const item of entries) if (!bad.has(item.name) && degree.get(item.name) > 0) fail.push({ ...item, error: '循环依赖' })
    return { ordered, fail }
}

let context = { targets: {}, push() {}, tool() {}, untool() {} }

function hooks() {
    return { ...context, targets: { ...context.targets, Store, Extension } }
}

async function weave(entry) {
    if (await exists(join(entry.folder, 'backend.js'))) {
        // 时间戳绕过 Bun 的 ESM import 缓存：toggle 开关会走 Loader.start 重新 weave 同一路径，
        // 不加时间戳会拿到上一次的旧模块，扩展改动不生效。
        const module = await import(`${entry.folder}/backend.js?t=${Date.now()}`)
        const ctx = Extension.scope(entry.name, hooks())
        await module.default(ctx)
    }
    const hasFrontend = await exists(join(entry.folder, 'frontend/index.js'))
    loaded.set(entry.name, { ...entry, frontend: hasFrontend ? `/api/extensions/${entry.name}/frontend.js` : undefined })
}

export const Loader = {
    hook(next) { context = { ...context, ...next } },
    roots() { return [join(root, 'extensions'), join(homedir(), '.agents', 'extensions')] },

    async scan(roots = Loader.roots()) {
        const found = []
        for (const dir of roots) found.push(...await scan(dir))
        const unique = new Map()
        for (const entry of found) unique.set(entry.name, entry)
        return [...unique.values()]
    },

    list() {
        return [...loaded.values()].map(({ name, version, error, frontend, manifest }) => ({ name, version, error, url: error ? undefined : frontend, description: manifest?.description }))
    },

    entries() { return Loader.list().filter(item => item.url) },

    inspect() { return { ...Extension.inspect(), loaded: Loader.list() } },

    async start(options = {}) {
        for (const name of [...loaded.keys()]) Loader.stop(name)
        const disabled = new Set(options.disabled ?? (await Store.config().catch(() => ({}))).extensions?.disabled ?? [])
        const found = []
        const skipped = []
        for (const entry of await Loader.scan(options.roots ?? Loader.roots())) {
            if (disabled.has(entry.name)) skipped.push({ ...entry, error: '已关闭' })
            else found.push(entry)
        }
        const { ordered, fail } = sort(found)
        for (const item of [...skipped, ...fail]) loaded.set(item.name, item)
        for (const entry of ordered) {
            try { await weave(entry) } catch (error) {
                Extension.revert(entry.name)
                loaded.set(entry.name, { ...entry, error: error.message ?? String(error) })
            }
        }
        return Loader.list()
    },

    stop(name) {
        const dependents = [...loaded.values()].filter(item => !item.error && (item.manifest?.requires ?? []).includes(name)).map(item => item.name)
        for (const one of dependents) Loader.stop(one)
        Extension.revert(name)
        Bundle.forget(name)
        const entry = loaded.get(name)
        if (entry && !entry.error) loaded.set(name, { ...entry, error: '已关闭', frontend: undefined })
    },

    async bundle(name) {
        const entry = loaded.get(name)
        if (!entry || entry.error || !entry.frontend) return null
        return Bundle.pack(name, entry.folder)
    },

    // 改关闭名单后整体重排再启动，好让依赖关系重新成立。
    async toggle(name, enabled) {
        const config = await Store.config()
        const disabled = new Set(config.extensions?.disabled ?? [])
        if (enabled) disabled.delete(name)
        else disabled.add(name)
        await Store.configure({ ...config, extensions: { ...config.extensions, disabled: [...disabled] } })
        return Loader.start()
    },

    // 测试里清掉全部已加载扩展，不改配置。
    reset() {
        for (const name of [...loaded.keys()]) {
            Extension.revert(name)
            Bundle.forget(name)
            loaded.delete(name)
        }
    },
}
