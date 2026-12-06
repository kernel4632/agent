/*
数据管理：整份 config.json 的导出、导入和存储位置。
- data.meta：数据目录和 config.json 的完整路径（设置页显示「存储位置」）。
- data.export：导出整份配置；secrets=false 时把 providers[].apiKey 换成占位符。
- data.import：导入前校验是 JSON 对象，然后整份替换配置；脱敏文件里的占位符密钥会换回同名供应商
  当前配置里的 apiKey。有 settings 时替换走 settings.save，活会话的模型列表一起刷新。

只新增这三个动作，其余走已有的 settings.get / settings.save；没有备份目录，不做旧版的「配置备份」。
占位符沿用旧版写法 '••••••'：导出的脱敏文件再导入时，按它认出「这里原本有密钥」。
调用示例：
    const { path } = await Extension.invoke('data.meta', {})
    const config = await Extension.invoke('data.export', { secrets: false })   // 脱敏
    await Extension.invoke('data.import', { config })
*/

import { join } from 'node:path'

const MASK = '••••••'

/** @param {unknown} value */
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** 复制一份配置，把供应商密钥换成占位符；其余字段原样保留。 @param {Record<string, any>} config */
function masked(config) {
    const copy = structuredClone(config)
    for (const provider of Array.isArray(copy.providers) ? copy.providers : []) {
        if (isObject(provider) && provider.apiKey) provider.apiKey = MASK
    }
    return copy
}

// 脱敏文件导入时保留同名供应商已有的密钥：占位符换回当前配置的值，其余供应商按文件里的写。
/** @param {Record<string, any>} next @param {Record<string, any>} current */
function keepSecrets(next, current) {
    const existing = new Map((Array.isArray(current.providers) ? current.providers : []).map(provider => [provider?.name, provider]))
    for (const provider of Array.isArray(next.providers) ? next.providers : []) {
        if (!isObject(provider) || provider.apiKey !== MASK) continue
        provider.apiKey = existing.get(provider.name)?.apiKey || ''
    }
    return next
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    ctx.op('data.meta', () => {
        const home = ctx.Store.home()                                   // AGENT_HOME 或 ~/.agent
        return { home, path: join(home, 'config.json') }
    })

    ctx.op('data.export', async (/** @type {{ secrets?: boolean }} */ { secrets } = {}) => {
        const config = await ctx.Store.config()
        return secrets === true ? config : masked(config)               // 默认脱敏，密钥不出本机
    })

    ctx.op('data.import', async (/** @type {{ config?: unknown }} */ { config } = {}) => {
        // 边界检查只做一次：导入的必须是一整份 JSON 对象，数组和 null 都不算。
        if (!isObject(config)) throw Object.assign(new Error('配置文件必须是 JSON 对象'), { status: 400 })
        const current = await ctx.Store.config()
        const next = keepSecrets(structuredClone(/** @type {Record<string, any>} */ (config)), current)
        // 有 settings 扩展时走 settings.save：它会把供应商变化同步进活会话的模型列表，
        // 导入后底栏的模型选择器立刻是新的。settings 被关掉时退回 Store.configure，导入本身仍可用。
        const settings = ctx.use('settings')
        return settings ? ctx.Extension.invoke('settings.save', { config: next }) : ctx.Store.configure(next)
    })
}
