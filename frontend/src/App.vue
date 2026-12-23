<!--
聊天界面本体，Material 3 骨架：消息区 + 底部输入区。只管把 agent-core 的消息、流式回复、思考、工具、压缩、审批、错误画出来，并能发送、停止、审批。
主题两套：kima 组件读 --kima-*（applyKimaTheme 从种子色生成），m3e 组件读 --md-sys-color-*（m3e-theme 从种子色生成），都跟随系统亮暗。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { applyKimaTheme, KimaButton, KimaHint, KimaInput } from '@kernel4632/kima'
import '@m3e/web/theme' // 注册 m3e-theme 元素：给里面的 m3e 组件生成 --md-sys-color-* 变量
import { chat, messageReasoning, messageText, type RequestRecord, type Usage } from './app'

// 主题种子色（kima 1.8 的默认靛蓝）：kima（--kima-*）和 m3e（--md-sys-color-*）共用这一个来源。
const SEED = '#596fd5'
applyKimaTheme(SEED) // 写入 --kima-* 颜色变量；系统切换亮暗时 kima 自己重算

const input = ref('')
const list = ref<HTMLElement>()
const shell = ref<HTMLElement>()
const following = ref(true) // 用户上翻后保持阅读位置，由“回到最新”恢复跟随
const height = ref(window.innerHeight)
const inputLimit = computed(() => Math.min(200, Math.round(height.value * 0.27)))

let observer: ResizeObserver
onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
        height.value = entry.contentRect.height
    })
    observer.observe(shell.value!)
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

function requestMeta(request?: { model?: string; first?: number; duration?: number; usage?: RequestRecord['usage'] }) {
    if (!request) return ''
    const parts: string[] = []
    if (request.model) parts.push(request.model)
    if (request.first !== undefined && Number.isFinite(request.first)) parts.push(`首字 ${seconds(request.first)}`)
    if (request.duration !== undefined && Number.isFinite(request.duration))
        parts.push(`耗时 ${seconds(request.duration)}`)
    if (request.usage) {
        const tokens: string[] = []
        if (request.usage.input !== undefined) tokens.push(`输入 ${request.usage.input}`)
        if (request.usage.output !== undefined) tokens.push(`输出 ${request.usage.output}`)
        if (request.usage.cacheRead) tokens.push(`缓存读 ${request.usage.cacheRead}`)
        if (request.usage.cacheWrite) tokens.push(`缓存写 ${request.usage.cacheWrite}`)
        if (tokens.length) parts.push(tokens.join(' / '))
    }
    return parts.join(' · ')
}

function usageText(usage: Usage) {
    const parts = [`输入 ${usage.inputTokens}`, `输出 ${usage.outputTokens}`]
    if (usage.cacheReadTokens) parts.push(`缓存读 ${usage.cacheReadTokens}`)
    if (usage.cacheWriteTokens) parts.push(`缓存写 ${usage.cacheWriteTokens}`)
    parts.push(`总计 ${usage.totalTokens}`)
    return parts.join(' / ')
}

function answerMeta(answer: { steps: number; usage: Usage } | null) {
    return answer ? `本次 ${answer.steps} 步 · ${usageText(answer.usage)}` : ''
}

function retryText(retry: { attempt: number; message: string; delay: number } | null) {
    return retry ? `请求失败：${retry.message}，${seconds(retry.delay)} 后重试（第 ${retry.attempt} 次）` : ''
}

function toolDuration(tool: { start?: number; end?: number }) {
    return tool.start !== undefined && tool.end !== undefined ? seconds(tool.end - tool.start) : ''
}

function decide(toolCallId: string, allow: boolean) {
    void chat.approve(toolCallId, allow, allow ? undefined : '用户拒绝')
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

// 距离底部 80px 内继续跟随。
function onScroll(event: Event) {
    const element = event.target as HTMLElement
    following.value = element.scrollHeight - element.scrollTop - element.clientHeight < 80
}

function scrollToLatest() {
    following.value = true // 用户明确回到末尾后，继续跟随流式输出
    list.value?.scrollTo({ top: list.value.scrollHeight })
}

// 新消息仅在接近底部时跟随，用户阅读前文时不抢滚动位置。
watch(
    () => [
        chat.history.length,
        chat.draft,
        chat.reasoning,
        chat.tools.map(tool => `${tool.toolCallId}:${tool.status}:${tool.output.length}`).join(),
        chat.compact?.text ?? '',
        chat.warnings.length,
        chat.approvals.length,
        chat.answer,
    ],
    () => {
        if (following.value)
            void nextTick(() => {
                if (following.value) scrollToLatest() // 等待渲染期间用户上翻时仍保留阅读位置
            })
    },
)
</script>

<template>
    <m3e-theme :color="SEED" scheme="auto" motion="expressive">
        <div ref="shell" class="shell">
            <main class="main">
                <div class="stage">
                    <div id="messages" ref="list" class="messages" @scroll="onScroll">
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
                                <div
                                    v-if="
                                        (message.role === 'assistant' || message.role === 'compact') && message.request
                                    "
                                    class="meta"
                                >
                                    {{ requestMeta(message.request) }}
                                </div>
                            </div>
                        </template>
                        <details v-if="chat.reasoning" class="reasoning reasoning--live" open>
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
                            <div class="compact__title">
                                正在压缩上下文（{{ compactReason(chat.compact?.reason) }}）
                            </div>
                            <details v-if="chat.compact?.reasoning" class="reasoning" open>
                                <summary>思考中…</summary>
                                <div class="reasoning__text">{{ chat.compact?.reasoning }}</div>
                            </details>
                            <div v-if="chat.compact?.text">{{ chat.compact?.text }}</div>
                        </div>
                        <p v-for="warning in chat.warnings" :key="warning" class="warning">警告：{{ warning }}</p>
                        <p v-if="chat.retry" class="warning">{{ retryText(chat.retry) }}</p>
                        <p v-if="chat.error" class="error">{{ chat.error.message }}</p>
                        <div v-if="chat.answer" class="meta answer">{{ answerMeta(chat.answer) }}</div>
                    </div>
                    <div class="dock">
                        <KimaButton
                            v-if="!following"
                            class="latest"
                            variant="tonal"
                            icon="hugeicons:arrow-down-02"
                            @click="scrollToLatest"
                            >回到最新</KimaButton
                        >
                        <div v-if="chat.approvals.length" class="approvals">
                            <div v-for="approval in chat.approvals" :key="approval.toolCallId" class="approval">
                                <span
                                    >工具 <strong>{{ approval.toolName }}</strong> 要执行，是否允许？</span
                                >
                                <div class="approval__actions">
                                    <KimaButton variant="tonal" @click="decide(approval.toolCallId, false)"
                                        >拒绝</KimaButton
                                    >
                                    <KimaButton variant="filled" @click="decide(approval.toolCallId, true)"
                                        >允许</KimaButton
                                    >
                                </div>
                            </div>
                        </div>
                        <form class="composer" @submit.prevent="submit">
                            <KimaInput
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
                            <KimaHint v-if="chat.run !== null" text="停止" placement="top">
                                <KimaButton
                                    variant="filled"
                                    danger
                                    :padding="12"
                                    icon="hugeicons:stop"
                                    aria-label="停止生成"
                                    @click="chat.stop()"
                                />
                            </KimaHint>
                            <KimaHint v-else text="发送" placement="top">
                                <KimaButton
                                    type="submit"
                                    variant="filled"
                                    :padding="12"
                                    icon="hugeicons:arrow-up-01"
                                    aria-label="发送消息"
                                    :disabled="!input.trim() || !chat.ready"
                                />
                            </KimaHint>
                        </form>
                    </div>
                </div>
            </main>
        </div>
    </m3e-theme>
</template>

<style>
* {
    box-sizing: border-box;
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

@media (prefers-reduced-motion: reduce) {
    :root {
        --kima-duration-base: 0ms !important; /* Kima 的 JS 高度动画读取根元素时长 */
    }
}
</style>

<style scoped>
m3e-theme {
    display: block;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
}

.shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
}

.main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    overflow: hidden;
    container-type: inline-size;
}

.stage {
    --gutter: max(clamp(12px, 4cqi, 32px), (100cqi - 752px) / 2);
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

.messages {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: 20px var(--gutter) 24px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    overflow-wrap: anywhere;
}

/* 消息保留自然高度，长消息由列表滚动。 */
.messages > * {
    flex-shrink: 0;
}

.message {
    white-space: pre-wrap;
}

.message--user {
    align-self: flex-end;
    max-width: 75%;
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
}

.reasoning__text {
    margin-top: 4px;
    white-space: pre-wrap;
}

.reasoning--live {
    flex-shrink: 0;
}

.meta {
    margin-top: 4px;
    color: var(--kima-on-surface-variant);
    font-size: 0.8rem;
    white-space: normal;
}

.answer {
    align-self: flex-start;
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
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-inline: var(--gutter);
    padding-bottom: max(clamp(6px, 2dvh, 20px), env(safe-area-inset-bottom));
    min-height: 0;
    max-height: 100%;
    overflow-y: auto;
}

.latest {
    margin-bottom: 8px;
    align-self: center;
    flex-shrink: 0;
}

.approvals {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    margin-bottom: 8px;
}

.approval {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 16px;
    background: var(--kima-surface-container-low);
}

.approval__actions {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
}

.composer {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    width: 100%;
    min-width: 0;
    padding: 10px 10px 10px 14px;
    border: 0;
    border-radius: 26px;
    background: var(--kima-surface-container);
}

.composer :deep(.kima-input) {
    flex: 1;
    min-width: 0;
    padding: 0;
}

.composer :deep(.kima-hint) {
    flex: none;
}
</style>
