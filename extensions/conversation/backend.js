/*
对话：阅读偏好，登记设置页「通用」组里的一页。
只有一个字段 config.appearance.autoExpandTools——工具运行中自动展开、结束后自动收起；
关掉后所有工具过程都等你亲手点开。宿主前端 Process.vue / ToolCall.vue 通过
web/src/preferences.ts 的 preferences.autoExpandTools 读它，没有配置时保持「自动」。

读出配置时补默认值 true：设置页的开关一开始就是真实状态，导出的配置也带着这个字段。
调用示例：
    ctx.use('settings').add({ id: 'conversation', title: '对话', fields: [...] })
*/

/** @param {Record<string, any>} config */
function normalize(config) {
    const raw = config.appearance && typeof config.appearance === 'object' ? config.appearance : {}
    return { ...config, appearance: { ...raw, autoExpandTools: raw.autoExpandTools !== false } }
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    const settings = /** @type {{ add(form: { id: string, title: string, fields: any }): void } | undefined} */ (ctx.use('settings'))
    settings?.add({
        id: 'conversation',
        title: '对话',
        fields: [
            {
                key: 'appearance.autoExpandTools', type: 'boolean', label: '自动展开和收起工具过程',
                description: '工具执行时自动展开过程，结束后自动收起。关闭后需要手动点开每一步',
            },
        ],
    })

    ctx.patch(ctx.Store, 'config', /** @param {() => Promise<Record<string, any>>} original */ original => async () => normalize(await original()))
}
