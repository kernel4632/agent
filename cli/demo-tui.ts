/*
演示启动器（一次性，看 TUI 效果用）：带一个假模型起后端，再拉起 TUI，全在一个终端窗口里。
假模型把你问的问题回显出来，一个字一个字流式吐（每字 50ms），看着像真模型在思考。
跑法：bun cli/demo-tui.ts

用一份临时配置（不碰你真实的 ~/.agent/config.json）：写个模型名让顶栏显示得像选好了模型；
clock 模组开着（顶栏有它的 TUI 时钟），它提问前注入的「现在是 …」由回显函数跳过，不污染回显。
*/
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MockLanguageModelV4 } from 'ai/test'

// 临时配置必须在 import backend 之前设好：backend/config.ts 在模块加载时就读 AGENT_CONFIG。
const cfgDir = join(process.env.TEMP ?? '.', 'agent-demo-tui')
mkdirSync(cfgDir, { recursive: true })
const cfgPath = join(cfgDir, 'config.json')
writeFileSync(
    cfgPath,
    JSON.stringify({
        core: { loop: { idleRounds: 1 } },
        server: { port: 34580, hostname: '127.0.0.1', devPort: 34581 },
        disabled: [],
        settings: { model: 'demo/假模型' },
    }),
)
process.env.AGENT_CONFIG = cfgPath

const { app } = await import('backend')
const { loadBackend } = await import('../load/mods')
const { buildTui } = await import('../load/run')

// 取最后一次用户消息的文字，用来回显。clock 模组会在提问前注入「现在是 …」，跳过它，回显用户真正问的话。
function lastUserText(prompt: any[]): string {
    for (const m of [...prompt].reverse()) {
        if (m.role !== 'user') continue
        if (typeof m.content === 'string') {
            if (!m.content.startsWith('现在是 ')) return m.content
        } else if (Array.isArray(m.content)) {
            const text = m.content
                .filter((p: any) => p.type === 'text')
                .map((p: any) => p.text)
                .join('')
            if (text && !text.startsWith('现在是 ')) return text
        }
    }
    return ''
}

const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
}

const mock = new MockLanguageModelV4({
    modelId: 'demo',
    doStream: async options => {
        const q = lastUserText(options.prompt as any[])
        const reply = `你问的是「${q || '（空）'}」。这是终端 TUI 的流式演示——假模型一个字一个字吐出来，就像真模型在思考。Esc 打断，Ctrl+C 退出。`
        const chars = [...reply]
        const stream = new ReadableStream({
            async start(controller) {
                controller.enqueue({ type: 'text-start', id: 't' })
                for (const ch of chars) {
                    await Bun.sleep(50)
                    controller.enqueue({ type: 'text-delta', id: 't', delta: ch })
                }
                controller.enqueue({ type: 'text-end', id: 't' })
                controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage })
                controller.close()
            },
        })
        return { stream }
    },
    doGenerate: async () => {
        throw new Error('只走流式')
    },
})

// 假模型顶上：不管配置里有没有选模型，都用它。
const baseOptions = app.options
app.options = config => ({ ...baseOptions(config), model: mock })

await loadBackend(app)
app.apply(app.config)
app.serve(34580, '127.0.0.1')
console.log('[demo] 假模型后端起在 34580，构建 TUI…')

await buildTui()
const child = Bun.spawn(['bun', join(import.meta.dir, 'tui', 'dist', 'main.js')], {
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
    env: { ...process.env, AGENT_BASE: 'http://127.0.0.1:34580' },
})
await child.exited
