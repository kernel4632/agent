/*
系统提示词：设置页里的一行宽 textarea，写进 config.system。
agent-core 1.4 的 Config 有 system 字段；Agents.options 的 rest(config) 会把 providers / models 以外的配置
（含 system）原样交给 Agent.create，所以这里只登记表单、把值守住是字符串，再把改动并进已打开的会话。
已打开的会话下一条请求就生效；新会话在 Agents.open 时从 Store.config() 读到同一份。
调用示例：设置页改「系统提示词」→ settings.set → Store.configure → 这里把 system 写进活会话。
*/

/** @param {Record<string, any>} config */
function normalize(config) {
    if (!('system' in config)) return config                  // 没碰这个字段的写入（扩展开关、MCP 等）原样放行
    return { ...config, system: typeof config.system === 'string' ? config.system : '' }   // 只认字符串；空串表示不用提示词
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    const settings = /** @type {{ add(form: { id: string, title: string, note?: string, fields: any }): void } | undefined } */ (ctx.use('settings'))
    settings?.add({
        id: 'prompt',
        title: '系统提示词',
        fields: [
            {
                key: 'system',
                type: 'textarea',
                rows: 10,
                label: '系统提示词',
                description: '设置助手的身份、回复偏好和工作规则。留空表示不使用系统提示词',
            },
        ],
    })

    // 写：守住字符串，并把新值并进已打开的会话（core 每次请求都读 agent.config）。
    ctx.patch(ctx.Store, 'configure', /** @param {(data: Record<string, any>) => Promise<Record<string, any>>} original */ original => async data => {
        const next = normalize(data)
        if ('system' in next) for (const current of ctx.Agents.all()) current.agent.config = { ...current.agent.config, system: next.system }
        return original(next)
    })
}
