/*
技能：扫描四处目录里带 SKILL.md 的文件夹，把目录注入到 before-ask 事件，模型要用全文时再调 skill 工具。
关闭名单写在 config.skills.disabled。
列表只带摘要和来源；正文由 skill.read 在打开阅读弹窗时才读，列表不把几 KB 的正文一起带出来。
调用示例：
    const items = await Extension.invoke('skill.list', {})        // [{ name, title, description, source, path, enabled }]
    const detail = await Extension.invoke('skill.read', { name })  // 同一条 + body
*/

import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// 扫描顺序就是同名技能的覆盖顺序：越靠前越先被看到。source 是给界面显示来源标签用的短语。
/** @returns {Array<{ label: string, path: string }>} */
function homes() {
    return [
        { label: '项目', path: join(dirname(fileURLToPath(import.meta.url)), '../../skills') },
        { label: '当前目录', path: join(process.cwd(), 'skills') },
        { label: '~/.agents/skills', path: join(homedir(), '.agents', 'skills') },
        { label: '数据目录', path: join(process.env.AGENT_HOME || join(homedir(), '.agent'), 'skills') },
    ]
}

/** @param {string} path */
async function exists(path) {
    try { return (await stat(path)).isDirectory() } catch { return false }
}

// SKILL.md 开头常有 --- 夹着的 frontmatter（name / description 等），不算正文，也不算说明的第一行。
/** @param {string} text */
function withoutFrontmatter(text) {
    return text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
}

/** @param {string} text @param {string} name */
function summary(text, name) {
    const body = withoutFrontmatter(text)
    const title = body.match(/^#\s+(.+)$/m)?.[1]?.trim() || name
    const line = body.split('\n').map(item => item.trim()).find(item => item && !item.startsWith('#')) || ''
    return { name, title, description: line.slice(0, 160) }
}

/** @returns {Promise<Array<{ name: string, title: string, description: string, source: string, path: string }>>} */
export async function scan() {
    const found = new Map()
    for (const home of homes()) {
        if (!await exists(home.path)) continue
        for (const name of await readdir(home.path)) {
            if (found.has(name)) continue
            const file = join(home.path, name, 'SKILL.md')
            const text = await readFile(file, 'utf8').catch(() => null)
            if (text != null) found.set(name, { ...summary(text, name), source: home.label, path: file })
        }
    }
    return [...found.values()]
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    ctx.tool(join(dirname(fileURLToPath(import.meta.url)), 'tools/skill.js'))
    ctx.op('skill.list', async () => {
        const disabled = new Set((await ctx.Store.config()).skills?.disabled ?? [])
        return (await scan()).map(item => ({ ...item, enabled: !disabled.has(item.name) }))
    })
    // 阅读弹窗要正文时才读整份文件。找不到时带 404 标记抛错，server.js 会把它原样发给页面。
    ctx.op('skill.read', async (/** @type {{ name: string }} */ { name }) => {
        const skill = (await scan()).find(item => item.name === name)
        if (!skill) throw Object.assign(new Error(`找不到技能 ${name}`), { status: 404 })
        const text = await readFile(skill.path, 'utf8')
        return { ...skill, body: withoutFrontmatter(text).trim() }
    })
    ctx.op('skill.toggle', async (/** @type {{ name: string, enabled: boolean }} */ { name, enabled }) => {
        const config = await ctx.Store.config()
        const disabled = new Set(config.skills?.disabled ?? [])
        if (enabled) disabled.delete(name)
        else disabled.add(name)
        await ctx.Store.configure({ ...config, skills: { ...config.skills, disabled: [...disabled] } })
        return ctx.Extension.invoke('skill.list', {})
    })
    ctx.patch(ctx.Agents, 'callbacks', /** @param {(id: string) => Record<string, any>} original */ original => id => {
        const base = original(id)
        const onEvent = base.onEvent
        return {
            ...base,
            /** @param {any} event */
            onEvent(event) {
                if (event.type === 'before-ask') {
                    // core 1.4：注入时机是 before-ask 事件。先让更内层的扩展注入，再拼自己的技能目录。
                    return Promise.resolve(onEvent?.(event)).then(async () => {
                        // 技能目录只在会话首轮注入：目录基本不变，每轮重发是上下文噪音，
                        // 弱模型（textTools）会被重复目录带偏（todo 扩展同款教训，见其注释）。
                        const started = ctx.Agents.get(id)?.agent.history.some(message => message.role === 'user') ?? false
                        if (started) return
                        const disabled = new Set((await ctx.Store.config()).skills?.disabled ?? [])
                        const items = (await scan()).filter(item => !disabled.has(item.name))
                        if (!items.length) return
                        const catalog = items.map(item => `- ${item.name}：${item.title}${item.description ? `，${item.description}` : ''}`).join('\n')
                        event.inject(`可用技能（用 skill 工具、参数 name 读取全文）：\n${catalog}`)
                    })
                }
                return onEvent?.(event)
            },
        }
    })
}
