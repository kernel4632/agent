/*
设置模组的后端：
- PUT  /api/settings          整份保存 config.json：写回文件、生效，再推一条 settings:config 给所有网页
- POST /api/settings/models   替网页去问供应商有哪些模型
- 包住 app.options：选了「当前模型」时，用它的地址、密钥、协议覆盖 core 里的同名设置
*/

import { app } from 'backend'
import { write, type Config } from 'backend/config'
import { t } from 'elysia'

type Values = Record<string, any>

// config.settings.model 形如「供应商名/模型 ID」；找到就返回要覆盖的连接设置，找不到返回空对象。
function selected(config: Config) {
    const settings: Values = config.settings ?? {}
    const [name, id] = String(settings.model ?? '').split(/\/(.*)/)
    const provider = (settings.providers ?? []).find((item: Values) => item.name === name)
    const model = provider?.models?.find((item: Values) => item.id === id)
    if (!model) return {}
    return {
        baseURL: provider.baseURL,
        apiKey: provider.apiKey,
        protocol: provider.protocol,
        model: model.id,
        ...(model.context ? { maxContextTokens: model.context } : {}),
        // agent-core 1.15 把 textTools 挪进了 request；选中模型时覆盖它，保留 core 里 request 的其余设置。
        request: { ...(config.core?.request ?? {}), textTools: model.textTools },
    }
}

const options = app.options
app.options = config => ({ ...options(config), ...selected(config) })

app.http.put(
    '/api/settings',
    ({ body }) => {
        write(body)
        app.config = body
        app.apply(body)
        app.push({ type: 'settings:config', config: body })
        return { ok: true }
    },
    {
        // 整份 config.json：已知三块锁住类型（缺 server 直接 422），其余块归各模组，形状不限。
        body: t.Object(
            {
                core: t.Optional(t.Record(t.String(), t.Any())),
                server: t.Object({ port: t.Number(), hostname: t.Optional(t.String()), devPort: t.Number() }),
                disabled: t.Optional(t.Array(t.String())),
            },
            { additionalProperties: true },
        ),
    },
)

app.http.post(
    '/api/settings/models',
    async ({ body, status }) => {
        const { baseURL, apiKey, protocol } = body
        const url = new URL(`${baseURL.replace(/\/$/, '')}/models`)
        if (protocol === 'gemini' && apiKey) url.searchParams.set('key', apiKey)
        const headers: Record<string, string> = apiKey
            ? { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
            : {}
        try {
            const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) })
            if (!response.ok) {
                return status(502, { error: `供应商返回 ${response.status}：${(await response.text()).slice(0, 200)}` })
            }
            const data = await response.json()
            // OpenAI / Anthropic 是 data[].id，Gemini 是 models[].name（带 models/ 前缀）。
            const ids = data.data?.map((item: Values) => item.id)
            const names = data.models?.map((item: Values) => String(item.name).replace(/^models\//, ''))
            const models: string[] = ids ?? names ?? []
            return { models: models.sort() }
        } catch (error) {
            return status(502, { error: `连不上供应商：${(error as Error).message}` })
        }
    },
    {
        body: t.Object({
            baseURL: t.String({ minLength: 1, error: '先填服务地址' }),
            apiKey: t.Optional(t.String()),
            protocol: t.Optional(t.String()),
        }),
    },
)
