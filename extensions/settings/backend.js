/*
设置：汇总各扩展登记的表单描述（字段带 type / label / description），并负责读写 config.json。
供应商列表不走表单，由前端的结构化编辑器整份写 providers。
其他扩展通过 ctx.use('settings').add(...) 追加一项；字段 key 用点号路径指向配置里的位置。
*/

/** @param {Record<string, unknown>} data @param {string} key */
function get(data, key) {
    return key.split('.').reduce((/** @type {Record<string, any> | undefined} */ cursor, part) => cursor?.[part], data)
}

/** @param {Record<string, unknown>} data @param {string} key @param {unknown} value */
function set(data, key, value) {
    const parts = key.split('.')
    const last = /** @type {string} */ (parts.pop())
    let cursor = data
    for (const part of parts) {
        if (cursor[part] == null || typeof cursor[part] !== 'object') cursor[part] = {}
        cursor = /** @type {Record<string, unknown>} */ (cursor[part])
    }
    cursor[last] = value
    return data
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    /** @type {Array<{ id: string, title: string, fields: any, note?: string }>} */
    const forms = []
    const api = {
        /** @param {{ id: string, title: string, fields: any, note?: string }} form */
        add(form) { forms.push(form) },
        list() { return forms },
        get,
    }
    ctx.expose(api)
    api.add({
        id: 'models',
        title: '模型',
        fields: (/** @type {Record<string, any>} */ _config, /** @type {Array<{ value: string, label: string }>} */ models) => [
            { key: 'models.chat', type: 'select', label: '对话模型', description: '新对话默认用它；已有对话可在输入框下方单独切换', options: [{ value: '', label: '（未选择）' }, ...models] },
            { key: 'models.compact', type: 'select', label: '压缩模型', description: '上下文快满时用来写总结', options: [{ value: '', label: '和对话模型相同' }, ...models] },
        ],
    })
    /** @param {Record<string, any>} config */
    async function refresh(config) {
        for (const current of ctx.Agents.all()) {
            current.models = ctx.Models.list(config)
            const modelId = current.model || config.models?.chat
            if (!modelId) continue
            try {
                current.agent.config = { ...current.agent.config, ...ctx.Models.resolve(config, modelId, current.effort) }
                current.model = modelId
                current.fault = ''
            } catch (error) { current.fault = error instanceof Error ? error.message : String(error) }
        }
        return config
    }
    ctx.op('settings.forms', async () => {
        const config = await ctx.Store.config()
        // 停用的供应商（Models.list 标 off）仍然列出来：正在用的模型不能从下拉里凭空消失；
        // 名字后面加「已停用」，真选它发消息时 resolve 会报「供应商 X 已关闭」。
        const models = ctx.Models.list(config).map(item => ({ value: item.id, label: item.off ? `${item.name}（已停用）` : item.name }))
        return forms.map(form => ({ ...form, fields: typeof form.fields === 'function' ? form.fields(config, models) : form.fields }))
    })
    ctx.op('settings.get', () => ctx.Store.config())
    ctx.op('settings.set', async (/** @type {{ key: string, value: unknown }} */ { key, value }) => refresh(await ctx.Store.configure(set(await ctx.Store.config(), key, value))))
    ctx.op('settings.save', async (/** @type {{ config: Record<string, unknown> }} */ { config }) => refresh(await ctx.Store.configure(config)))
    ctx.op('settings.toggle', async (/** @type {{ name: string, enabled: boolean }} */ { name, enabled }) => ctx.Loader.toggle(name, enabled))
    ctx.op('settings.extensions', () => ctx.Loader.list())
}
