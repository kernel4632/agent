/*
markdown 渲染模组的纯函数测试：parse(text) → 渲染段（见 mods/markdown/frontend/render.ts）。
覆盖：普通文本、代码块（语言标签 + 高亮 + 原文）、行内公式、块级公式、表格、xss 消毒、中文、代码块里的公式不被吃。
*/

import { afterEach, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { parse, type Segment } from '../mods/markdown/frontend/render.ts'

// 取第一条 markdown 段的 html（多数用例只看段落渲染）。
function markdownHtml(text: string) {
    const segment = parse(text).find(item => item.kind === 'markdown')
    expect(segment?.kind).toBe('markdown')
    return (segment as Extract<Segment, { kind: 'markdown' }>).html
}

test('普通文本：段落和加粗', () => {
    expect(markdownHtml('你好 **世界**')).toContain('<strong>世界</strong>')
})

test('代码块：语言标签、hljs 高亮、原文留给复制按钮', () => {
    const segments = parse('```ts\nconst n = 1\n```')
    expect(segments).toHaveLength(1)
    const code = segments[0]
    expect(code.kind).toBe('code')
    if (code.kind !== 'code') return
    expect(code.lang).toBe('ts')
    expect(code.raw).toBe('const n = 1\n')
    expect(code.html).toContain('hljs-keyword') // const 被高亮成关键字
})

test('行内公式：katex 渲染', () => {
    expect(markdownHtml('欧拉公式 $e^{i\\pi}+1=0$ 成立')).toContain('katex')
})

test('块级公式：displayMode', () => {
    expect(markdownHtml('$$\n\\int_0^1 x dx\n$$')).toContain('katex-display')
})

test('代码块里的公式原样保留，不被 katex 吃掉', () => {
    const [code] = parse('```txt\n$a_b$\n```')
    expect(code.kind).toBe('code')
    if (code.kind === 'code') expect(code.raw).toBe('$a_b$\n')
})

test('表格：外包横向滚动容器', () => {
    const html = markdownHtml('| a | b |\n| --- | --- |\n| 1 | 2 |')
    expect(html).toContain('<div class="md-table"><table>')
    expect(html).toContain('<td>1</td>')
})

test('xss 消毒：script 标签被剥掉', () => {
    const html = markdownHtml('<script>alert(1)</script>正文')
    expect(html).not.toContain('<script')
    expect(html).toContain('正文')
})

test('javascript: 链接不成链接：markdown-it 先拦下（渲染成字面文字），xss 是兜底', () => {
    const html = markdownHtml('[点我](javascript:alert(1))')
    expect(html).not.toContain('<a href="javascript:')
})

test('中文：加粗和分段', () => {
    const html = markdownHtml('**中文**\n\n第二段')
    expect(html).toContain('<strong>中文</strong>')
    expect(html).toContain('第二段')
})

// 编译真实消息组件。按钮仅替换为原生 button，保留插槽、属性和点击事件。
// Vue 自带内存渲染器即可验证行为，不需要 DOM、浏览器或额外测试依赖。
const componentPath = fileURLToPath(new URL('../mods/markdown/frontend/Message.vue', import.meta.url))
const outputPath = fileURLToPath(new URL('../mods/tool-output/frontend/ToolOutput.vue', import.meta.url))
const toolsPath = fileURLToPath(new URL('../mods/markdown/frontend/tools.ts', import.meta.url))
const appPath = fileURLToPath(new URL('../frontend/src/app.ts', import.meta.url))
const frontendRequire = createRequire(new URL('../frontend/package.json', import.meta.url))
const { compileScript, parse: parseVue } = frontendRequire('vue/compiler-sfc')
const build = await Bun.build({
    entrypoints: ['message-test-entry'],
    target: 'bun',
    plugins: [
        {
            name: 'message-component-test',
            setup(builder) {
                builder.onResolve({ filter: /^vue$/ }, () => ({ path: frontendRequire.resolve('vue') }))
                // 内存渲染器保留 Web Component 标签和插槽，只跳过浏览器注册。
                builder.onResolve({ filter: /^@m3e\/web\/(card|expansion-panel)$/ }, ({ path }) => ({
                    path: frontendRequire.resolve(path),
                    namespace: 'm3e',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'm3e' }, () => ({ contents: '', loader: 'js' }))
                builder.onResolve({ filter: /^message-test-entry$/ }, () => ({
                    path: 'entry',
                    namespace: 'message-test',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'message-test' }, () => ({
                    contents: `export { default as Message } from ${JSON.stringify(componentPath)};
                    export { default as ToolOutput } from ${JSON.stringify(outputPath)};
                    export { toolView } from ${JSON.stringify(toolsPath)};
                    export { chat } from ${JSON.stringify(appPath)};
                    export { createRenderer, h, nextTick } from 'vue';`,
                    loader: 'ts',
                    resolveDir: dirname(appPath),
                }))
                builder.onResolve({ filter: /^@kernel4632\/kima$/ }, () => ({
                    path: 'buttons',
                    namespace: 'message-buttons',
                }))
                builder.onLoad({ filter: /.*/, namespace: 'message-buttons' }, () => ({
                    contents: `import { h } from 'vue';
                    export const KimaButton = (props, { slots }) => h('button', props, slots.default?.());
                    export const KimaIcon = () => h('span');`,
                    loader: 'js',
                    resolveDir: dirname(appPath),
                }))
                builder.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
                    const source = await readFile(path, 'utf8')
                    const compilerOptions = { isCustomElement: (tag: string) => tag.startsWith('m3e-') }
                    const { descriptor } = parseVue(source, { templateParseOptions: compilerOptions })
                    return {
                        contents: compileScript(descriptor, {
                            id: 'message-test',
                            inlineTemplate: true,
                            templateOptions: { compilerOptions },
                        }).content,
                        loader: 'ts',
                        resolveDir: dirname(path),
                    }
                })
            },
        },
    ],
})
if (!build.success) throw new AggregateError(build.logs, '消息组件测试编译失败')
const runtime = await import(
    `data:text/javascript;base64,${Buffer.from(await build.outputs[0].text()).toString('base64')}`
)

type TestNode = { type: string; text: string; props: Record<string, any>; children: TestNode[]; parent?: TestNode }
const node = (type: string, text = ''): TestNode => ({ type, text, props: {}, children: [] })
const renderer = runtime.createRenderer({
    createElement: (type: string) => node(type),
    createText: (text: string) => node('#text', text),
    createComment: () => node('#comment'),
    setText: (target: TestNode, text: string) => {
        target.text = text
    },
    setElementText: (target: TestNode, text: string) => {
        target.text = text
        target.children = []
    },
    parentNode: (target: TestNode) => target.parent,
    nextSibling: (target: TestNode) => {
        const siblings = target.parent?.children ?? []
        return siblings[siblings.indexOf(target) + 1] ?? null
    },
    patchProp: (target: TestNode, key: string, _previous: unknown, value: unknown) => {
        target.props[key] = value
    },
    insert: (child: TestNode, parent: TestNode, anchor?: TestNode) => {
        if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
        const index = anchor ? parent.children.indexOf(anchor) : -1
        parent.children.splice(index < 0 ? parent.children.length : index, 0, child)
        child.parent = parent
    },
    remove: (child: TestNode) => {
        child.parent?.children.splice(child.parent.children.indexOf(child), 1)
    },
})

const roots: TestNode[] = []
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
afterEach(() => {
    for (const root of roots.splice(0)) renderer.render(null, root) // 卸载组件并停止 watcher。
    runtime.toolView.value = undefined
    Object.assign(runtime.chat, { history: [], run: null, draft: '' })
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
    else Reflect.deleteProperty(navigator, 'clipboard')
})

function renderMessage(index: number) {
    const root = node('root')
    roots.push(root)
    renderer.render(runtime.h(runtime.Message, { message: runtime.chat.history[index] }), root)
    return root
}

function allNodes(root: TestNode): TestNode[] {
    return [root, ...root.children.flatMap(allNodes)]
}

function visibleText(root: TestNode): string {
    return root.text + root.children.map(visibleText).join('')
}

function button(root: TestNode, label: string) {
    return allNodes(root).find(item => item.type === 'button' && visibleText(item) === label)
}

test('消息组件：纯工具调用可见，混合正文保留工具顺序', () => {
    runtime.chat.history = [{ role: 'assistant', content: [{ type: 'tool-call', toolName: 'read' }] }]
    expect(visibleText(renderMessage(0))).toContain('调用工具 read')
    runtime.chat.history.push({
        role: 'assistant',
        content: [
            { type: 'text', text: '开始' },
            { type: 'tool-call', toolName: 'search' },
            { type: 'tool-result', toolName: 'search', output: { value: '找到' } },
            { type: 'text', text: '结束' },
        ],
    })
    const elements = allNodes(renderMessage(1)).filter(
        item => item.props.class === 'markdown' || item.props.class === 'tool',
    )
    expect(elements.map(item => item.props.innerHTML ?? visibleText(item))).toEqual([
        '<p>开始</p>\n',
        '调用工具 search',
        'search 返回："找到"',
        '<p>结束</p>\n',
    ])
})

test('工具输出：并发逆序、缺失结果、错误、原文复制、关闭回落', async () => {
    runtime.toolView.value = runtime.ToolOutput
    const text = '  <script>\n' + '长输出'.repeat(2000)
    const call = (toolCallId: string) => ({ type: 'tool-call', toolName: 'read', toolCallId, input: toolCallId })
    runtime.chat.history = [{ role: 'assistant', content: [call('a'), call('b'), call('c')] }]
    const calls = renderMessage(0)
    expect(allNodes(calls).some(item => item.props.class === 'actions')).toBe(false)
    runtime.chat.history.push({
        role: 'tool',
        content: [
            { ...call('b'), type: 'tool-result', output: { type: 'error-text', value: text } },
            { ...call('a'), type: 'tool-result', output: { type: 'text', value: 'ok' } },
        ],
    })
    await runtime.nextTick()
    expect(visibleText(calls)).toContain('#3 · 调用 · 暂无结果')
    const results = renderMessage(1)
    expect(visibleText(results)).toBe('')
    const panels = allNodes(calls).filter(item => item.type === 'm3e-expansion-panel')
    expect(panels.map(item => item.props.open)).toEqual([undefined, undefined, undefined])
    expect(visibleText(panels[1])).toContain('#2 · 错误')
    expect(visibleText(panels[0])).toContain('#1 · 输出')
    expect(
        allNodes(panels[1])
            .filter(item => item.type === 'pre')
            .map(item => item.text),
    ).toEqual(['b', text])
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
            writeText: async (value: string) => {
                copied = value
            },
        },
    })
    await button(panels[1], '复制参数')!.props.onClick()
    expect(copied).toBe('b')
    await button(panels[1], '复制输出')!.props.onClick()
    expect(copied).toBe(text)
    runtime.toolView.value = undefined
    await runtime.nextTick()
    expect(visibleText(results)).toContain('read 返回："ok"')
})

test('消息组件：只有最后助手正文显示重试，生成中和新用户消息后隐藏', async () => {
    runtime.chat.history = [
        { role: 'user', content: '问题' },
        { role: 'assistant', content: '旧回复' },
        { role: 'assistant', content: '最终回复' },
    ]
    expect(button(renderMessage(1), '重新生成')).toBeUndefined()
    const root = renderMessage(2)
    expect(button(root, '重新生成')).toBeDefined()
    runtime.chat.run = 1
    await runtime.nextTick()
    expect(button(root, '重新生成')).toBeUndefined()
    runtime.chat.run = null
    runtime.chat.draft = '正在写'
    await runtime.nextTick()
    expect(button(root, '重新生成')).toBeUndefined()
    runtime.chat.draft = ''
    runtime.chat.history.push({ role: 'user', content: '新问题' })
    await runtime.nextTick()
    expect(button(root, '重新生成')).toBeUndefined()
})

test('消息组件：相邻正文沿用双换行拼接，代码围栏可以跨 part', () => {
    const parts = ['```ts\nconst first = 1', 'const second = 2\n```', '- 第一项', '- 第二项']
    runtime.chat.history = [{ role: 'assistant', content: parts.map(text => ({ type: 'text', text })) }]
    const root = renderMessage(0)
    const expected = parse(parts.join('\n\n'))
    const rendered = allNodes(root).filter(item => item.type === 'code' || item.props.class === 'markdown')
    expect(rendered.map(item => item.props.innerHTML)).toEqual(expected.map(segment => segment.html))
    expect(button(root, '复制代码')).toBeDefined()
})

test('消息组件：复制整条包含工具名，成功与失败均反馈', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
            writeText: async (text: string) => {
                copied.push(text)
            },
        },
    })
    runtime.chat.history = [
        {
            role: 'assistant',
            content: [
                { type: 'text', text: '正文' },
                { type: 'tool-call', toolName: 'read' },
            ],
        },
    ]
    const root = renderMessage(0)
    await button(root, '复制')!.props.onClick()
    await runtime.nextTick()
    expect(copied).toEqual(['正文\n调用工具 read'])
    expect(button(root, '已复制')).toBeDefined()
    navigator.clipboard.writeText = async () => {
        throw new Error('denied')
    }
    await button(root, '已复制')!.props.onClick()
    await runtime.nextTick()
    expect(button(root, '复制失败，请重试')).toBeDefined()
})
