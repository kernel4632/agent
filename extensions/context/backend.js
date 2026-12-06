/*
上下文设置：自动压缩阈值与压缩后保留的原文，字段对应 agent-core 1.4 的 config。
见 web/node_modules/@kernel4632/agent-core/dist/types/src/types.d.ts：
- compactThreshold：用量达到这个比例时自动压缩，core 默认 0.8；
- context.head：压缩后仍原样保留最前面的用户轮数，0 表示不留；
- context.beforeSummary：总结之前保留最近几轮原文，core 默认 10；
- context.budget：这两段原文合计最多占上下文窗口多少，core 默认 0.3。

表单由 settings 扩展渲染（ctx.use('settings').add）。读写 config 时把值收进合法范围：
输入框能填任意数字，手改 config.json 也可能越界，这里是配置的边界，不合法的值一律当默认。
已打开的会话同步合并新值，新会话在 Agents.open 时从 Store.config() 读到同一份。
调用示例：设置页改「自动压缩阈值」→ settings.set → Store.configure → 这里的 normalize。
*/

const LIMITS = {
    threshold: { fallback: 0.8, min: 0.1, max: 0.99, integer: false },    // 自动压缩阈值，和 core 默认一致
    head: { fallback: 0, min: 0, max: 10, integer: true },                // 开场保留轮数，旧版上限 10
    beforeSummary: { fallback: 10, min: 0, max: 10, integer: true },      // 最近保留轮数，和 core 默认一致
    budget: { fallback: 0.3, min: 0, max: 1, integer: false },            // 两段原文合计占上下文的比例，和 core 默认一致
}

/** @param {unknown} value @param {{ fallback: number, min: number, max: number, integer: boolean }} limit */
function clamp(value, limit) {
    const number = Number(value)                                      // 空值 / 非数字都走默认
    if (!Number.isFinite(number)) return limit.fallback
    const bounded = Math.min(limit.max, Math.max(limit.min, number))  // 先收进范围
    return limit.integer ? Math.round(bounded) : Math.round(bounded * 100) / 100   // 轮数取整，比例留两位小数
}

/** @param {Record<string, any>} config */
function normalize(config) {
    const raw = config.context && typeof config.context === 'object' ? config.context : {}
    return {
        ...config,
        compactThreshold: clamp(config.compactThreshold, LIMITS.threshold),
        context: {
            ...raw,                                                   // 不认识的 context 字段原样保留
            head: clamp(raw.head, LIMITS.head),
            beforeSummary: clamp(raw.beforeSummary, LIMITS.beforeSummary),
            budget: clamp(raw.budget, LIMITS.budget),
        },
    }
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    const settings = /** @type {{ add(form: { id: string, title: string, note?: string, fields: any }): void } | undefined } */ (ctx.use('settings'))
    settings?.add({
        id: 'context',
        title: '上下文',
        note: '阈值 0.1–0.99，轮数 0–10，预算 0–1；留空按默认值处理。',
        fields: [
            { key: 'compactThreshold', type: 'number', label: '自动压缩阈值', description: '上下文用到这个比例时，先把较早的对话总结成摘要，再继续回答（0.1–0.99，默认 0.8）' },
            { key: 'context.head', type: 'number', label: '开场保留轮数', description: '压缩后仍然原样保留最前面几轮对话。0 表示不留，只使用摘要和最近几轮（默认 0）' },
            { key: 'context.beforeSummary', type: 'number', label: '最近保留轮数', description: '总结之前保留最近几轮对话的原文，让压缩后还能接着当前话题（默认 10）' },
            { key: 'context.budget', type: 'number', label: '原文预算', description: '开场和最近保留的原文合计最多占多少上下文窗口，超了就少留几轮（0–1，默认 0.3）' },
        ],
    })

    // 读：没写过的字段也给默认值，设置页和 core 看到的是同一个数。
    ctx.patch(ctx.Store, 'config', /** @param {() => Promise<Record<string, any>>} original */ original => async () => normalize(await original()))

    // 写：先收范围再落盘，同时把新值并进已打开的会话（core 每次请求都读 agent.config）。
    ctx.patch(ctx.Store, 'configure', /** @param {(data: Record<string, any>) => Promise<Record<string, any>>} original */ original => async data => {
        const next = normalize(data)
        for (const current of ctx.Agents.all()) {
            current.agent.config = { ...current.agent.config, compactThreshold: next.compactThreshold, context: next.context }
        }
        return original(next)
    })
}
