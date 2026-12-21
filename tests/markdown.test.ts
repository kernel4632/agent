/*
markdown 渲染模组的纯函数测试：parse(text) → 渲染段（见 mods/markdown/frontend/render.ts）。
覆盖：普通文本、代码块（语言标签 + 高亮 + 原文）、行内公式、块级公式、表格、xss 消毒、中文、代码块里的公式不被吃。
*/

import { expect, test } from 'bun:test'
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
