/*
设置模组自己的设置：供应商和模型，存在 config.settings。
这也是写法示例：供应商是带模板的列表（OpenAI 兼容 / Anthropic / Gemini 三种），
模型列表上有个「获取模型列表」按钮，按钮里的逻辑直接写在这里，调后端接口 /api/settings/models。
*/

import type { Section, Template, Values } from './schema'

const model: Template = {
    label: '模型',
    title: item => item.name || item.id || '未命名模型',
    fields: {
        id: { type: 'string', label: '模型 ID' },
        name: { type: 'string', label: '显示名' },
        context: { type: 'number', label: '上下文 token', hint: '会填进 maxContextTokens' },
        textTools: { type: 'boolean', label: '用文字模拟工具调用', default: false },
    },
}

function provider(label: string, baseURL: string, protocol: string): Template {
    return {
        label,
        title: item => item.name || label,
        fields: {
            name: { type: 'string', label: '名字', hint: '「当前模型」里用它区分供应商' },
            baseURL: { type: 'string', label: '服务地址', default: baseURL },
            apiKey: { type: 'secret', label: '密钥' },
            protocol: {
                type: 'select',
                label: '协议',
                default: protocol,
                options: [{ value: 'chat' }, { value: 'responses' }, { value: 'anthropic' }, { value: 'gemini' }],
            },
            models: {
                type: 'list',
                label: '模型',
                templates: { model },
                actions: [{ label: '获取模型列表', run: fetchModels }],
            },
        },
    }
}

// 让后端去问供应商有哪些模型（浏览器直接问会被跨域拦住，也会把密钥露在网页里），把没有的加进列表。
async function fetchModels({ list, parent }: { list: Values[]; parent: Values }) {
    const response = await fetch('/api/settings/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseURL: parent.baseURL, apiKey: parent.apiKey, protocol: parent.protocol }),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? `获取失败（${response.status}）`)
    for (const id of result.models as string[]) {
        if (!list.some(item => item.id === id)) list.push({ template: 'model', id, textTools: false })
    }
}

export default {
    label: '模型',
    fields: {
        model: {
            type: 'select',
            label: '当前模型',
            hint: '选了就用它的地址、密钥和协议，覆盖「基础」里的同名设置',
            options: root =>
                (root.settings?.providers ?? []).flatMap((item: Values) =>
                    (item.models ?? []).map((one: Values) => ({
                        value: `${item.name}/${one.id}`,
                        label: `${item.name} · ${one.name || one.id}`,
                    })),
                ),
        },
        providers: {
            type: 'list',
            label: '供应商',
            templates: {
                openai: provider('OpenAI 兼容', 'https://api.openai.com/v1', 'chat'),
                anthropic: provider('Anthropic', 'https://api.anthropic.com/v1', 'anthropic'),
                gemini: provider('Gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini'),
            },
        },
    },
} satisfies Section
