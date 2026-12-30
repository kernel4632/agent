<!--
聊天界面本体，Material 3 骨架：消息区 + 底部输入区。只管把 agent-core 的消息、流式回复、思考、工具、压缩、审批、错误画出来，并能发送、停止、审批。
主题：kima 组件读 --kima-*（applyKimaTheme 从种子色生成），跟随系统亮暗。
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { applyKimaTheme, KimaButton, KimaInput } from '@kernel4632/kima'
import { chat, messageReasoning, messageText } from './app'

// 主题种子色（kima 1.8 的默认靛蓝）。
const SEED = '#596fd5'
applyKimaTheme(SEED) // 写入 --kima-* 颜色变量；系统切换亮暗时 kima 自己重算

const input = ref('')
const main = ref<HTMLElement>()
const height = ref(window.innerHeight)
const inputLimit = computed(() => Math.min(200, Math.round(height.value * 0.27)))

let observer: ResizeObserver
onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
        height.value = entry.contentRect.height
    })
    observer.observe(main.value!)
})
onBeforeUnmount(() => {
    observer.disconnect()
})

// 显示的消息：有正文、思考或工具调用/结果的都显示（compact 总结也显示）。
const visible = computed(() => chat.history.filter(message => messageText(message) || messageReasoning(message)))

const TOOL_STATUS: Record<string, string> = {
    writing: '生成参数中',
    ready: '等待执行',
    running: '执行中',
    done: '完成',
    error: '出错',
    cancelled: '已取消',
}

function toolStatus(status: string) {
    return TOOL_STATUS[status] ?? status
}

const COMPACT_REASON: Record<string, string> = { auto: '自动', overflow: '超长', manual: '手动' }

function compactReason(reason?: string) {
    return (reason && COMPACT_REASON[reason]) || reason || ''
}

function seconds(ms: number) {
    if (!Number.isFinite(ms)) return ''
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
}

function retryText(retry: { attempt: number; message: string; delay: number } | null) {
    return retry ? `请求失败：${retry.message}，${seconds(retry.delay)} 后重试（第 ${retry.attempt} 次）` : ''
}

function toolDuration(tool: { start?: number; end?: number }) {
    return tool.start !== undefined && tool.end !== undefined ? seconds(tool.end - tool.start) : ''
}

function submit() {
    const text = input.value.trim()
    if (!text || chat.run !== null || !chat.ready) return
    input.value = ''
    void chat.send(text)
}

// 输入法选字中不发送，Shift+Enter 换行。
function enter(event: KeyboardEvent) {
    if (event.isComposing || event.shiftKey) return
    event.preventDefault()
    submit()
}

function onInput(value: string | number | boolean | null) {
    input.value = value == null ? '' : String(value)
}
</script>

<template>
    <main ref="main" class="main">
        <div id="chat" class="pane">
            <div id="messages" class="messages">
                <template v-for="(message, index) in visible" :key="message.id ?? index">
                    <div
                        class="message"
                        :class="{
                            'message--user': message.role === 'user',
                            'message--compact': message.role === 'compact',
                            'message--error': message.role === 'error',
                        }"
                    >
                        <details v-if="messageReasoning(message)" class="reasoning">
                            <summary>思考</summary>
                            <div class="reasoning__text">{{ messageReasoning(message) }}</div>
                        </details>
                        <div v-if="message.role === 'compact'" class="compact__title">上下文已压缩</div>
                        <div v-if="messageText(message)">{{ messageText(message) }}</div>
                    </div>
                </template>
                <details v-if="chat.reasoning" class="reasoning" open>
                    <summary>思考中…</summary>
                    <div class="reasoning__text">{{ chat.reasoning }}</div>
                </details>
                <div v-if="chat.draft" class="message">{{ chat.draft }}</div>
                <div v-for="tool in chat.tools" :key="tool.toolCallId" class="tool">
                    <div class="tool__header">
                        <span class="tool__name">{{ tool.toolName }}</span>
                        <span class="tool__status">{{ toolStatus(tool.status) }}</span>
                        <span v-if="toolDuration(tool)" class="meta">{{ toolDuration(tool) }}</span>
                    </div>
                    <pre v-if="tool.input" class="tool__body">{{ tool.input }}</pre>
                    <pre v-if="tool.output" class="tool__body">{{ tool.output }}</pre>
                </div>
                <div v-if="chat.compact" class="message message--compact">
                    <div class="compact__title">正在压缩上下文（{{ compactReason(chat.compact?.reason) }}）</div>
                    <details v-if="chat.compact?.reasoning" class="reasoning" open>
                        <summary>思考中…</summary>
                        <div class="reasoning__text">{{ chat.compact?.reasoning }}</div>
                    </details>
                    <div v-if="chat.compact?.text">{{ chat.compact?.text }}</div>
                </div>
                <p v-for="warning in chat.warnings" :key="warning" class="warning">警告：{{ warning }}</p>
                <p v-if="chat.retry" class="warning">{{ retryText(chat.retry) }}</p>
                <p v-if="chat.error" class="error">{{ chat.error.message }}</p>
            </div>
            <div class="dock">
                <form class="composer" @submit.prevent="submit">
                    <KimaInput
                        class="field"
                        multiline
                        grow
                        :rows="1"
                        :max-height="inputLimit"
                        background="transparent"
                        :model-value="input"
                        :placeholder="chat.ready ? '输入消息' : '请先选择模型'"
                        @update:model-value="onInput"
                        @keydown.enter="enter"
                    />
                    <KimaButton
                        v-if="chat.run !== null"
                        variant="filled"
                        danger
                        :padding="12"
                        icon="hugeicons:stop"
                        aria-label="停止生成"
                        @click="chat.stop()"
                    />
                    <KimaButton
                        v-else
                        type="submit"
                        variant="filled"
                        :padding="12"
                        icon="hugeicons:arrow-up-02"
                        aria-label="发送消息"
                        :disabled="!input.trim() || !chat.ready"
                    />
                </form>
            </div>
        </div>
    </main>
</template>

<style>
* {
    box-sizing: border-box;
}

html,
body,
#app {
    width: 100%;
    height: 100%;
}

body {
    margin: 0;
    font-family:
        system-ui,
        -apple-system,
        'Segoe UI',
        'PingFang SC',
        'Hiragino Sans GB',
        'Microsoft YaHei',
        'Noto Sans CJK SC',
        sans-serif;
    font-size: 1rem;
    line-height: 1.5;
    color: var(--kima-on-surface);
    background: var(--kima-surface);
}

::selection {
    background: var(--kima-primary-container);
}

@media (prefers-reduced-motion: reduce) {
    :root {
        --kima-duration-base: 0ms !important; /* Kima 的 JS 高度动画读取根元素时长 */
    }
}
</style>

<style scoped>
.main {
    width: 100%;
    height: 100dvh;
    overflow: hidden;
    container-type: inline-size;
}

.pane {
    --gutter: max(clamp(12px, 4cqi, 32px), (100cqi - 752px) / 2);
    width: 100%;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    min-height: 0;
}

.messages {
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    gap: 20px;
    width: 100%;
    margin: 0 auto;
    padding: 20px var(--gutter) 96px;
    overflow-wrap: anywhere;
}

/* 消息保留自然高度，长消息由 pane 滚动。 */
.messages > * {
    flex-shrink: 0;
}

.message {
    white-space: pre-wrap;
}

.message--user {
    align-self: flex-end;
    max-width: 75%;
    padding: 8px 12px;
    border-radius: 24px;
    background: var(--kima-primary-container);
    color: var(--kima-on-primary-container);
}

.message--compact {
    padding: 10px 14px;
    border: 1px dashed var(--kima-outline-variant);
    border-radius: 14px;
    color: var(--kima-on-surface-variant);
    font-size: 0.9rem;
}

.message--error {
    color: var(--kima-error);
}

.compact__title {
    margin-bottom: 4px;
    font-weight: 600;
}

.reasoning {
    margin-bottom: 6px;
    color: var(--kima-on-surface-variant);
    font-size: 0.9rem;
    white-space: normal;
}

.reasoning summary {
    cursor: pointer;
    user-select: none;
}

.reasoning__text {
    margin-top: 4px;
    white-space: pre-wrap;
}

.meta {
    margin-top: 4px;
    color: var(--kima-on-surface-variant);
    font-size: 0.8rem;
    white-space: normal;
}

.error {
    align-self: flex-start;
    margin: 0;
    color: var(--kima-error);
}

.warning {
    align-self: flex-start;
    margin: 0;
    padding: 6px 10px;
    border-radius: 10px;
    background: var(--kima-surface-container-low);
    color: var(--kima-on-surface-variant);
    font-size: 0.9rem;
    white-space: pre-wrap;
}

.tool {
    padding: 10px 14px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 14px;
    background: var(--kima-surface-container-low);
    font-size: 0.9rem;
}

.tool__header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
}

.tool__name {
    font-weight: 600;
}

.tool__status,
.tool__header .meta {
    color: var(--kima-on-surface-variant);
    font-size: 0.8rem;
}

.tool__header .meta {
    margin-top: 0;
}

.tool__body {
    max-height: 240px;
    margin: 6px 0 0;
    padding: 0;
    overflow: auto;
    color: var(--kima-on-surface-variant);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.85rem;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* 输入区和消息区同宽，左右居中。 */
.dock {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-inline: var(--gutter);
    padding-bottom: max(clamp(6px, 2dvh, 20px), env(safe-area-inset-bottom));
    min-height: 0;
}

.composer {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    width: 100%;
    padding: 8px;
    border-radius: 32px;
    background: var(--kima-surface-container);
}

/* 输入框占满输入区剩余空间。 */
.composer .field {
    flex: 1;
    min-width: 0;
}
</style>
