/*
markdown 渲染纯函数：把消息文本分成「渲染段」，Message.vue 按段渲染，测试直接调它。

    import { parse } from './render'
    parse('你好 **世界**')           // [{ kind: 'markdown', html: '<p>你好 <strong>世界</strong></p>\n' }]
    parse('```ts\nconst a = 1\n```') // [{ kind: 'code', lang: 'ts', html: '<span class="hljs-…', raw: 'const a = 1\n' }]

处理顺序（每个 markdown 段）：markdown-it 分词 → xss 消毒 → katex 公式 → 表格包滚动容器。
代码块单独成段：hljs 高亮出 html，raw 留着给复制按钮。
*/

import hljs from 'highlight.js'
import katex from 'katex'
import MarkdownIt from 'markdown-it'
import xss from 'xss'

// 一段渲染结果：markdown 段落（html 已消毒、公式已渲染），或代码块（html 已高亮、raw 是原文）。
export type Segment = { kind: 'markdown'; html: string } | { kind: 'code'; lang: string; html: string; raw: string }

// markdown-it：关 html（消息里的原始 HTML 标签转义成文字，xss 是第二道保险），开 linkify 自动认网址。
const md = new MarkdownIt({ html: false, linkify: true })

type Token = ReturnType<typeof md.parse>[number]

// --- 公式：$$...$$ 块级、$...$ 行内，katex 渲染。代码块不走这里，里面的 $ 原样保留 ---
function math(html: string) {
    return (
        html
            // 先块级再行内：行内的 $...$ 规则会把 $$x$$ 的内层先吃掉
            .replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) =>
                katex.renderToString(tex.trim(), { displayMode: true, throwOnError: false }),
            )
            .replace(
                // 行内：首尾不能是空白（避开「$5 到 $10」这种成对货币），中间不许换行
                /\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g,
                (_, tex) => katex.renderToString(tex, { throwOnError: false }),
            )
    )
}

// --- 表格：markdown-it 默认表格，外面包一层横向滚动容器，宽表不撑破画布 ---
function tables(html: string) {
    return html.replaceAll('<table>', '<div class="md-table"><table>').replaceAll('</table>', '</table></div>')
}

// --- 代码块：取语言标签，hljs 高亮；没语言或不认识就自动检测 ---
function code(token: Token): Segment {
    const lang = token.info.trim().split(/\s+/)[0] // fence 的 info 可能是「ts title=x」，只取第一个词
    const html =
        lang && hljs.getLanguage(lang)
            ? hljs.highlight(token.content, { language: lang }).value
            : hljs.highlightAuto(token.content).value
    return { kind: 'code', lang, html, raw: token.content }
}

// 把消息文本分成渲染段：连续的非代码块 token 合成一个 markdown 段，代码块（围栏或缩进）各自成段。
export function parse(text: string): Segment[] {
    const segments: Segment[] = []
    let run: Token[] = [] // 攒着当前这段的非代码块 token
    const flush = () => {
        if (!run.length) return
        const html = md.renderer.render(run, md.options, {}) // 这段 token 渲染回 HTML
        // xss 用默认白名单（markdown-it 产出的标签它都认）；表格容器在消毒之后才包上，class 不会被剥。
        segments.push({ kind: 'markdown', html: tables(math(xss(html))) })
        run = []
    }
    for (const token of md.parse(text, {})) {
        if (token.type === 'fence' || token.type === 'code_block') {
            flush() // 代码块前后各是一个 markdown 段
            segments.push(code(token))
        } else run.push(token)
    }
    flush()
    return segments
}
