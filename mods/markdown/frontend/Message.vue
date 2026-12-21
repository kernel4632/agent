<!--
单条消息的渲染（基座 ui.message 槽位，props 是 message）：
- 用户：右对齐气泡，纯文本 pre-wrap；
- 助手：markdown 直接铺在画布上（render.ts 分段：普通段落 v-html，代码块带「语言 + 复制」头部条）；
- 正在写出的回复（正文 === chat.draft）上方有思维链折叠卡片，生成中展开、写完自动折叠；
- 助手操作行支持键盘和触屏，复制结果直接显示在按钮上。
调用示例：<Message :message="message" />，消息来自基座 ui.message 槽位。
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { KimaButton, KimaIcon } from '@kernel4632/kima'
import { chat, messageText, type Message } from 'frontend'
import { parse, type Segment } from './render'
import { reasoning } from './reasoning'

const props = defineProps<{ message: Message }>()

const isUser = computed(() => props.message.role === 'user')
const isTool = computed(() => !isUser.value && props.message.role !== 'assistant')

// 助手正文：content 里 text part 的文字拼起来（基座包的 draft 也是这个形状）。
const text = computed(() => {
    const { content } = props.message
    if (typeof content === 'string') return content
    if (!Array.isArray(content)) return ''
    return content
        .filter((part: any) => part.type === 'text')
        .map((part: any) => part.text)
        .join('\n\n')
})

// 正文走 markdown，工具调用沿用基座的可见文字并保留原始顺序。
type MessageSegment = Segment | { kind: 'tool'; text: string }
const segments = computed<MessageSegment[]>(() => {
    if (isUser.value || isTool.value) return [] // 用户和工具角色由纯文本分支处理。
    const { content } = props.message
    if (!Array.isArray(content)) return parse(text.value)
    const result: MessageSegment[] = []
    let adjacent: string[] = [] // 相邻正文沿用双换行拼接，围栏和列表可跨 part 延续。
    const flush = () => {
        result.push(...parse(adjacent.join('\n\n')))
        adjacent = []
    }
    for (const part of content) {
        if (part.type === 'text') {
            adjacent.push(part.text)
            continue
        }
        const visible = messageText({ role: props.message.role, content: [part] })
        if (!visible) continue // 不可见部分不打断正文。
        flush()
        result.push({ kind: 'tool', text: visible }) // 工具名与结果共用基座格式。
    }
    flush()
    return result
})

// 重发最后用户消息只能放在本轮最后一条助手回复，避免旧消息操作误导。
const canRegenerate = computed(() => {
    const last = [...chat.history]
        .reverse()
        .find(message => (message.role === 'user' || message.role === 'assistant') && messageText(message))
    return (
        last === props.message &&
        last.role === 'assistant' &&
        !!text.value &&
        chat.run === null &&
        !chat.draft &&
        chat.history.some(message => message.role === 'user')
    )
})

// draft 判断：基座把正在写出的回复包成 { role: 'assistant', content: [{ type: 'text', text: chat.draft }] }，
// 正文和 chat.draft 相同就是它。
const isDraft = computed(() => !isUser.value && !isTool.value && chat.draft !== '' && text.value === chat.draft)

// 思维链卡片开合：生成中（chat.run 非 null）展开，生成完自动折叠。
const open = ref(false)
watch(
    () => chat.run !== null,
    running => (open.value = running),
    { immediate: true },
)

const copyFeedback = ref<Record<string, string>>({}) // 每个复制入口分别显示结果。
watch(text, () => (copyFeedback.value = {})) // 正文更新后，复制按钮重新表示当前内容。

async function copy(content: string, key: string) {
    try {
        await navigator.clipboard.writeText(content) // 写入成功后才向用户确认。
        copyFeedback.value[key] = '已复制'
    } catch {
        copyFeedback.value[key] = '复制失败，请重试' // 浏览器拒绝剪贴板时保留明确反馈。
    }
}

// 重新生成：取最后一条用户消息的文字再发一次；正在跑的时候不发（和基座发送按钮一致）。
function regenerate() {
    const last = [...chat.history].reverse().find(message => message.role === 'user')
    if (last && chat.run === null) void chat.send(messageText(last))
}
</script>

<template>
    <!-- 用户：右对齐气泡，纯文本。 -->
    <div v-if="isUser" class="bubble">{{ messageText(message) }}</div>

    <!-- 工具等其他角色：纯文本小字（和基座回落样式一致）。 -->
    <div v-else-if="isTool" class="tool">{{ messageText(message) }}</div>

    <!-- 助手：markdown 铺在画布上。 -->
    <div v-else class="assistant">
        <!-- 思维链卡片：只在正在写出的 draft 上方、且有思考文字时出现。 -->
        <div v-if="isDraft && reasoning.text" class="reasoning">
            <button type="button" class="reasoning__head" :aria-expanded="open" @click="open = !open">
                <KimaIcon :icon="open ? 'mdi:chevron-up' : 'mdi:chevron-down'" :size="18" />
                <span>
                    {{ reasoning.seconds === null ? '思考中…' : `思考了 ${reasoning.seconds.toFixed(1)} 秒` }}
                </span>
            </button>
            <div v-show="open" class="reasoning__body">{{ reasoning.text }}</div>
        </div>

        <!-- 渲染段：代码块带头部条（语言标签 + 复制按钮），其余是 v-html 的 markdown 段落。 -->
        <template v-for="(segment, index) in segments" :key="index">
            <div v-if="segment.kind === 'code'" class="code">
                <div class="code__bar">
                    <span class="code__lang">{{ segment.lang || '代码' }}</span>
                    <KimaButton
                        variant="text"
                        :icon="copyFeedback[`code-${index}`] === '已复制' ? 'mdi:check' : 'mdi:content-copy'"
                        :height="44"
                        @click="copy(segment.raw, `code-${index}`)"
                    >
                        <span aria-live="polite">{{ copyFeedback[`code-${index}`] || '复制代码' }}</span>
                    </KimaButton>
                </div>
                <pre
                    class="code__pre"
                    tabindex="0"
                    :aria-label="`${segment.lang || '代码'}代码块，可横向滚动`"
                ><code v-html="segment.html" /></pre>
            </div>
            <div v-else-if="segment.kind === 'tool'" class="tool">{{ segment.text }}</div>
            <div v-else class="markdown" v-html="segment.html" />
        </template>

        <!-- 桌面悬停或键盘聚焦显示操作，触屏始终可见。 -->
        <div class="actions">
            <KimaButton
                variant="text"
                :icon="copyFeedback.message === '已复制' ? 'mdi:check' : 'mdi:content-copy'"
                :height="44"
                @click="copy(messageText(message), 'message')"
            >
                <span aria-live="polite">{{ copyFeedback.message || '复制' }}</span>
            </KimaButton>
            <KimaButton
                v-if="canRegenerate"
                variant="text"
                icon="mdi:refresh"
                :height="44"
                :disabled="chat.run !== null"
                @click="regenerate"
                >重新生成</KimaButton
            >
        </div>
    </div>
</template>

<style scoped>
/* 用户气泡：primaryContainer 底色，24dp 圆角，靠右上的顶角收 6dp 当尾巴。 */
.bubble {
    align-self: flex-end;
    min-width: 0;
    max-width: 70%;
    padding: 10px;
    border-radius: 24px 6px 24px 24px;
    color: var(--kima-on-primary-container);
    background: var(--kima-primary-container);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    line-height: 1.6;
}

/* 工具等其他角色：纯文本小字。 */
.tool {
    align-self: flex-start;
    min-width: 0;
    max-width: 100%;
    font-size: 13px;
    color: var(--kima-on-surface-variant);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* 助手：无气泡，直接铺在画布上。 */
.assistant {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
    width: 100%;
    max-width: 100%;
    color: var(--kima-on-surface);
    line-height: 1.6;
    overflow-wrap: anywhere;
}

/* 思维链卡片：自定义 card + kima icon（M3 没有现成的折叠思考卡）。 */
.reasoning {
    min-width: 0;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 12px;
    overflow: hidden;
}

.reasoning__head {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 0;
    background: transparent;
    color: var(--kima-on-surface-variant);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
}

.reasoning__body {
    padding: 0 12px 10px;
    font-size: 13px;
    color: var(--kima-on-surface-variant);
    white-space: pre-wrap;
}

.reasoning__head:focus-visible,
.code__pre:focus-visible {
    outline: 2px solid var(--kima-primary);
    outline-offset: -3px;
}

/* 代码块：12dp 圆角，surfaceContainerHigh 更深底色。 */
.code {
    min-width: 0;
    max-width: 100%;
    border-radius: 12px;
    border: 1px solid var(--kima-outline-variant);
    background: var(--kima-surface-container-high);
    overflow: hidden;
}

.code__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 4px 2px 12px;
    border-bottom: 1px solid var(--kima-outline-variant);
}

.code__lang {
    min-width: 0;
    font-size: 12px;
    color: var(--kima-on-surface-variant);
}

.code__pre {
    max-width: 100%;
    margin: 0;
    padding: 14px 16px;
    overflow-x: auto;
    white-space: pre;
    overflow-wrap: normal;
    tab-size: 4;
    font-size: 13px;
    line-height: 1.5;
}

/* 高亮直接读取主题前景色，浅色和暗色跟随同一套 Kima 色板。 */
.code :deep(.hljs-comment),
.code :deep(.hljs-quote) {
    color: var(--kima-on-surface-variant);
    font-style: italic;
}

.code :deep(.hljs-keyword),
.code :deep(.hljs-selector-tag),
.code :deep(.hljs-formula) {
    color: var(--kima-primary);
}

.code :deep(.hljs-string),
.code :deep(.hljs-regexp),
.code :deep(.hljs-addition) {
    color: var(--kima-tertiary);
}

.code :deep(.hljs-number),
.code :deep(.hljs-symbol),
.code :deep(.hljs-link) {
    color: var(--kima-secondary);
}

.code :deep(.hljs-title),
.code :deep(.hljs-name),
.code :deep(.hljs-section),
.code :deep(.hljs-built_in) {
    color: var(--kima-primary);
}

.code :deep(.hljs-attr),
.code :deep(.hljs-variable),
.code :deep(.hljs-template-variable),
.code :deep(.hljs-type) {
    color: var(--kima-error);
}

/* 保留固定操作入口，长反馈和窄屏允许自然换行。 */
.actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    color: var(--kima-on-surface-variant);
}

@media (hover: hover) and (pointer: fine) {
    .actions {
        opacity: 0;
    }

    .assistant:hover > .actions,
    .assistant:focus-within > .actions {
        opacity: 1;
    }
}

.markdown {
    min-width: 0;
    max-width: 100%;
}

/* markdown 段落：v-html 的内容不带 scoped 标记，用 :deep 穿透。 */
.markdown :deep(p) {
    margin: 0 0 1em;
}

.markdown :deep(h1),
.markdown :deep(h2),
.markdown :deep(h3),
.markdown :deep(h4),
.markdown :deep(h5),
.markdown :deep(h6) {
    margin: 1.5em 0 0.6em;
    line-height: 1.3;
}

.markdown > :deep(:first-child) {
    margin-top: 0;
}

.markdown > :deep(:last-child) {
    margin-bottom: 0;
}

.markdown :deep(h1) {
    font-size: 1.4em;
}

.markdown :deep(h2) {
    font-size: 1.25em;
}

.markdown :deep(h3) {
    font-size: 1.1em;
}

.markdown :deep(ul),
.markdown :deep(ol) {
    margin: 0 0 1em;
    padding-left: 24px;
}

.markdown :deep(li + li) {
    margin-top: 0.35em;
}

.markdown :deep(li > ul),
.markdown :deep(li > ol) {
    margin-top: 0.35em;
}

.markdown :deep(blockquote) {
    margin: 0 0 8px;
    padding: 2px 12px;
    border-left: 3px solid var(--kima-outline-variant);
    color: var(--kima-on-surface-variant);
}

.markdown :deep(a) {
    color: var(--kima-primary);
    text-underline-offset: 3px;
}

.markdown :deep(hr) {
    margin: 12px 0;
    border: 0;
    border-top: 1px solid var(--kima-outline-variant);
}

.markdown :deep(img) {
    max-width: 100%;
    height: auto;
}

/* 行内代码。 */
.markdown :deep(code) {
    padding: 1px 5px;
    border-radius: 6px;
    background: var(--kima-surface-container-high);
    font-size: 0.9em;
}

/* 表格：render.ts 在外面包了 .md-table 横向滚动容器。 */
.markdown :deep(.md-table) {
    max-width: 100%;
    margin-bottom: 1em;
    overflow-x: auto;
}

.markdown :deep(table) {
    min-width: 100%;
    border-collapse: collapse;
    font-size: 0.9em;
}

.markdown :deep(th),
.markdown :deep(td) {
    padding: 8px 12px;
    border: 1px solid var(--kima-outline-variant);
    text-align: start;
    vertical-align: top;
}

.markdown :deep(th) {
    background: var(--kima-surface-container-high);
    font-weight: 600;
}

/* 公式保持数学排版，只在公式内部横向滚动。 */
.markdown :deep(.katex-display) {
    max-width: 100%;
    margin: 1em 0;
    overflow-x: auto;
    overflow-y: hidden;
}

.markdown :deep(.katex) {
    display: inline-block;
    max-width: 100%;
    padding-block: 0.15em;
    overflow-x: auto;
    overflow-y: hidden;
    overflow-wrap: normal;
    white-space: nowrap;
    vertical-align: middle;
}

@media (max-width: 600px) {
    .bubble {
        max-width: 90%;
    }

    .code__pre {
        padding: 12px;
    }
}
</style>
