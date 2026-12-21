<!--
单条消息的渲染（基座 ui.message 槽位，props 是 message）：
- 用户：右对齐气泡，纯文本 pre-wrap；
- 助手：markdown 直接铺在画布上（render.ts 分段：普通段落 v-html，代码块带「语言 + 复制」头部条）；
- 正在写出的回复（正文 === chat.draft）上方有思维链折叠卡片，生成中展开、写完自动折叠；
- 助手消息悬停出现操作行：复制整条、重新生成（重发最后一条用户消息）。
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

// 分成渲染段：只有助手消息走 markdown。
const segments = computed<Segment[]>(() => (isUser.value || isTool.value ? [] : parse(text.value)))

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

function copy(content: string) {
    void navigator.clipboard.writeText(content)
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
            <button type="button" class="reasoning__head" @click="open = !open">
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
                    <KimaButton variant="text" icon="mdi:content-copy" title="复制代码" @click="copy(segment.raw)" />
                </div>
                <pre class="code__pre"><code v-html="segment.html" /></pre>
            </div>
            <div v-else class="markdown" v-html="segment.html" />
        </template>

        <!-- 悬停操作行：复制整条、重新生成。 -->
        <div class="actions">
            <KimaButton variant="text" icon="mdi:content-copy" title="复制" @click="copy(text)" />
            <KimaButton
                variant="text"
                icon="mdi:refresh"
                title="重新生成"
                :disabled="chat.run !== null"
                @click="regenerate"
            />
        </div>
    </div>
</template>

<style scoped>
/* 用户气泡：primaryContainer 底色，24dp 圆角，靠右上的顶角收 6dp 当尾巴。 */
.bubble {
    align-self: flex-end;
    max-width: 70%;
    padding: 10px;
    border-radius: 24px 6px 24px 24px;
    color: var(--kima-on-primary-container);
    background: var(--kima-primary-container);
    white-space: pre-wrap;
    line-height: 1.6;
}

/* 工具等其他角色：纯文本小字。 */
.tool {
    align-self: flex-start;
    font-size: 13px;
    color: var(--kima-on-surface-variant);
    white-space: pre-wrap;
}

/* 助手：无气泡，直接铺在画布上。 */
.assistant {
    display: flex;
    flex-direction: column;
    gap: 10px;
    color: var(--kima-on-surface);
    line-height: 1.6;
}

/* 思维链卡片：自定义 card + kima icon（M3 没有现成的折叠思考卡）。 */
.reasoning {
    border: 1px solid var(--kima-outline-variant);
    border-radius: 12px;
    overflow: hidden;
}

.reasoning__head {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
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

/* 代码块：12dp 圆角，surfaceContainerHigh 更深底色。 */
.code {
    border-radius: 12px;
    background: var(--kima-surface-container-high);
    overflow: hidden;
}

.code__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px 4px 2px 12px;
}

.code__lang {
    font-size: 12px;
    color: var(--kima-on-surface-variant);
}

.code__pre {
    margin: 0;
    padding: 8px 12px;
    overflow-x: auto;
    font-size: 13px;
    line-height: 1.5;
}

/* hljs 令牌配色：固定调色板（one-dark 系），在亮暗两种 surfaceContainerHigh 底色上都读得清。 */
.code :deep(.hljs-comment),
.code :deep(.hljs-quote) {
    color: #8b949e;
    font-style: italic;
}

.code :deep(.hljs-keyword),
.code :deep(.hljs-selector-tag),
.code :deep(.hljs-formula) {
    color: #c678dd;
}

.code :deep(.hljs-string),
.code :deep(.hljs-regexp),
.code :deep(.hljs-addition) {
    color: #98c379;
}

.code :deep(.hljs-number),
.code :deep(.hljs-symbol),
.code :deep(.hljs-link) {
    color: #d19a66;
}

.code :deep(.hljs-title),
.code :deep(.hljs-name),
.code :deep(.hljs-section),
.code :deep(.hljs-built_in) {
    color: #e5c07b;
}

.code :deep(.hljs-attr),
.code :deep(.hljs-variable),
.code :deep(.hljs-template-variable),
.code :deep(.hljs-type) {
    color: #e06c75;
}

/* 操作行：悬停才出现。 */
.actions {
    display: flex;
    gap: 4px;
    opacity: 0;
    transition: opacity 150ms var(--ease-standard);
}

.assistant:hover > .actions {
    opacity: 1;
}

/* markdown 段落：v-html 的内容不带 scoped 标记，用 :deep 穿透。 */
.markdown :deep(p) {
    margin: 0 0 8px;
}

.markdown :deep(p:last-child) {
    margin-bottom: 0;
}

.markdown :deep(h1),
.markdown :deep(h2),
.markdown :deep(h3),
.markdown :deep(h4),
.markdown :deep(h5),
.markdown :deep(h6) {
    margin: 12px 0 8px;
    line-height: 1.3;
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
    margin: 0 0 8px;
    padding-left: 24px;
}

.markdown :deep(blockquote) {
    margin: 0 0 8px;
    padding: 2px 12px;
    border-left: 3px solid var(--kima-outline-variant);
    color: var(--kima-on-surface-variant);
}

.markdown :deep(a) {
    color: var(--kima-primary);
}

.markdown :deep(hr) {
    margin: 12px 0;
    border: 0;
    border-top: 1px solid var(--kima-outline-variant);
}

.markdown :deep(img) {
    max-width: 100%;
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
    margin-bottom: 8px;
    overflow-x: auto;
}

.markdown :deep(table) {
    border-collapse: collapse;
}

.markdown :deep(th),
.markdown :deep(td) {
    padding: 4px 10px;
    border: 1px solid var(--kima-outline-variant);
}
</style>
