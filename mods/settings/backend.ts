/*
设置模组的后端：
- PUT  /api/settings          整份保存 config.json（交给 app.configure）
- POST /api/settings/models   替网页去问供应商有哪些模型
- 包住 app.apply：配置生效时，把「当前模型」的地址、密钥、协议填给 agent-core
*/

import { app } from 'backend'

type Values = Record<string, any>

// config.settings.model 形如「供应商名/模型 ID」；找到就覆盖 agent-core 的连接设置。
function select(config: Values) {
    const settings: Values = config.settings ?? {}
    const at = String(settings.model ?? '').indexOf('/')
    if (at < 0) return
    const provider = (settings.providers ?? []).find((item: Values) => item.name === settings.model.slice(0, at))
    const model = provider?.models?.find((item: Values) => item.id === settings.model.slice(at + 1))
    if (!provider || !model) return
    Object.assign(app.agent.config, {
        baseURL: provider.baseURL,
        apiKey: provider.apiKey,
        protocol: provider.protocol ?? 'chat',
        model: model.id,
        textTools: Boolean(model.textTools),
        ...(model.context ? { maxContextTokens: model.context } : {}),
    })
}

const apply = app.apply
app.apply = next => {
    apply(next)
    select(next)
}
select(app.config)

app.http.put('/api/settings', ({ body }) => {
    app.configure(body as Values)
    return { ok: true }
})

app.http.post('/api/settings/models', async ({ body, status }) => {
    const { baseURL, apiKey, protocol } = body as Values
    if (!baseURL) return status(400, { error: '先填服务地址' })
    const url = new URL(`${String(baseURL).replace(/\/$/, '')}/models`)
    if (protocol === 'gemini' && apiKey) url.searchParams.set('key', apiKey)
    const headers: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' } : {}
    try {
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) })
        if (!response.ok) return status(502, { error: `供应商返回 ${response.status}：${(await response.text()).slice(0, 200)}` })
        const data = await response.json()
        // OpenAI / Anthropic 是 data[].id，Gemini 是 models[].name（带 models/ 前缀）。
        const models: string[] = data.data?.map((item: Values) => item.id) ?? data.models?.map((item: Values) => String(item.name).replace(/^models\//, '')) ?? []
        return { models: models.sort() }
    } catch (error) {
        return status(502, { error: `连不上供应商：${(error as Error).message}` })
    }
})
