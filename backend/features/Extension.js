/*
扩展的改动记录器：patch 链、便捷登记、扩展之间的正式接口、拔出时撤销。
ctx 不是服务表，只记录这个扩展做过什么；本体固定，扩展从外面织入。

    const remove = Extension.patch(Models, 'resolve', original => (...args) => original(...args))
    const ctx = Extension.scope('todo', { push: Stream.push })
    ctx.tool(path); ctx.op('todo.add', handler); ctx.expose({ ... }); ctx.use('name')
    Extension.revert('todo')   // 撤掉它做过的全部改动
*/

const chains = new Map()
const undos = new Map()
const exposed = new Map()
const ops = new Map()
const errors = new Map()
const paths = []                                                         // 所有扩展登记的工具文件路径

function mark(owner, error) {
    errors.set(owner, String(error))
}

// 按层重新叠出 target[key]。三种情况，从最外层往里叠：
// wrap 出来的不是函数（如组件） → 直接替换，不包兜底（组件抛错本来就该显示出来）；
// 是函数但调用是同步的         → try/catch 包住，抛错记在层主名下并落到下一层（兜底）；
// 返回的是 Promise             → 拒绝同样记名、同样落到下一层。这样一层扩展坏了，下面照常工作。
function restack(target, key) {
    const chain = chains.get(target).get(key)
    target[key] = chain.layers.reduce((below, layer) => {
        const above = layer.wrap(below)
        if (typeof below !== 'function' || typeof above !== 'function') return above
        return (...args) => {
            try {
                const result = above(...args)
                return result instanceof Promise
                    ? result.catch(error => { mark(layer.owner, error); return below(...args) })
                    : result
            } catch (error) {
                mark(layer.owner, error)
                return below(...args)
            }
        }
    }, chain.original)
}

function track(owner, undo) {
    const list = undos.get(owner) ?? []
    list.push(undo)
    undos.set(owner, list)
    return undo
}

export const Extension = {

    // 包任意导出对象上的方法。后加载的在外层；返回撤掉这一层的函数。
    patch(target, key, wrap, owner = 'app') {
        if (!(key in target)) throw new Error(`patch 目标不存在：${key}`)
        const table = chains.get(target) ?? new Map()
        chains.set(target, table)
        if (!table.has(key)) table.set(key, { original: target[key], layers: [] })
        const layer = { owner, wrap }       // 这一层是谁包的、怎么包
        table.get(key).layers.push(layer)
        restack(target, key)
        return track(owner, () => {
            const chain = table.get(key)
            chain.layers = chain.layers.filter(item => item !== layer)
            restack(target, key)
        })
    },

    // 扩展入口拿到的 ctx：所有便捷写法都落到 patch 或登记上，并记在这个扩展名下。
    scope(name, hooks = {}) {
        errors.delete(name)
        undos.set(name, [])
        return {
            name,
            ...hooks.targets,
            patch: (target, key, wrap) => Extension.patch(target, key, wrap, name),
            tool(path) {
                paths.push(path)
                hooks.tool?.(path, name)
                return track(name, () => {
                    const at = paths.indexOf(path)
                    if (at >= 0) paths.splice(at, 1)
                    hooks.untool?.(path, name)
                })
            },
            op(opName, handler) {
                if (ops.has(opName)) throw new Error(`动作 ${opName} 已被登记`)
                ops.set(opName, { name, handler })
                track(name, () => ops.delete(opName))
            },
            push(id, event, data) { hooks.push?.(id, `${name}.${event}`, data) },
            expose(api) { exposed.set(name, api); track(name, () => exposed.delete(name)) },
            use(other) { return exposed.get(other) },
            onDispose(fn) { track(name, fn) },
        }
    },

    // 调用扩展登记的动作。
    async invoke(name, body) {
        const op = ops.get(name)
        if (!op) { const error = new Error(`没有这个动作：${name}`); error.status = 404; throw error }
        return op.handler(body)
    },

    // 取某个扩展 expose 的接口（server 装配层用；扩展之间走 ctx.use）。
    use(other) { return exposed.get(other) },

    // 当前已登记的工具路径（所有扩展合计，拔出时会拿掉）。
    paths() { return [...paths] },

    // 冲突可见：每个被包的方法现在由谁包着。
    inspect() {
        const patches = []
        for (const [target, table] of chains) {
            for (const [key, chain] of table) {
                if (chain.layers.length) patches.push({ method: key, owners: chain.layers.map(layer => layer.owner) })
            }
        }
        return { patches, errors: Object.fromEntries(errors), ops: [...ops.keys()] }
    },

    // 撤掉一个扩展的全部改动（逆序），并从登记里拿掉。
    revert(name) {
        for (const undo of (undos.get(name) ?? []).reverse()) {
            try { undo() } catch { /* 收尾失败不挡住其余撤销 */ }
        }
        undos.delete(name)
        errors.delete(name)
    },
}
