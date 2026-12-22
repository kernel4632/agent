<!--
聊天界面本体，Material 3 骨架：消息区 + 底部输入区。只管把 agent-core 的消息、流式回复、错误画出来，并能发送、停止。
主题两套：kima 组件读 --kima-*（applyKimaTheme 从种子色生成），m3e 组件读 --md-sys-color-*（m3e-theme 从种子色生成），都跟随系统亮暗。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { applyKimaTheme, KimaButton } from '@kernel4632/kima'
import '@m3e/web/theme' // 注册 m3e-theme 元素：给里面的 m3e 组件生成 --md-sys-color-* 变量
import { chat, messageText } from './app'

// 主题种子色：kima（--kima-*）和 m3e（--md-sys-color-*）共用这一个来源。
const SEED = '#6750a4'
applyKimaTheme(SEED) // 写入 --kima-* 颜色变量；系统切换亮暗时 kima 自己重算

const input = ref('')
const list = ref<HTMLElement>()
const box = ref<HTMLTextAreaElement>()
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

// 显示的消息：跳过 compact 和没有可见文字的。
const visible = computed(() => chat.history.filter(message => message.role !== 'compact' && messageText(message)))

function submit() {
    const text = input.value.trim()
    if (!text || chat.run !== null || !chat.ready) return
    input.value = ''
    void nextTick(resize)
    void chat.send(text)
}

// 输入法选字中不发送，Shift+Enter 换行。
function enter(event: KeyboardEvent) {
    if (event.isComposing || event.shiftKey) return
    event.preventDefault()
    submit()
}

// 输入框随内容长高，最高到 inputLimit。
function resize() {
    const element = box.value
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, inputLimit.value)}px`
}

function onInput(event: Event) {
    input.value = (event.target as HTMLTextAreaElement).value
    resize()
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
    () => [chat.history.length, chat.draft],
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
                        <div
                            v-for="(message, index) in visible"
                            :key="message.id ?? index"
                            class="message"
                            :class="{ 'message--user': message.role === 'user' }"
                        >
                            {{ messageText(message) }}
                        </div>
                        <div v-if="chat.draft" class="message">{{ chat.draft }}</div>
                        <p v-if="chat.error" class="error">{{ chat.error.message }}</p>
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
                        <form class="composer" @submit.prevent="submit">
                            <textarea
                                ref="box"
                                class="composer-textarea"
                                :value="input"
                                :placeholder="chat.ready ? '输入消息' : '请先选择模型'"
                                rows="1"
                                @input="onInput"
                                @keydown.enter="enter"
                            />
                            <KimaButton
                                v-if="chat.run !== null"
                                variant="filled"
                                danger
                                icon="hugeicons:stop"
                                title="停止"
                                aria-label="停止生成"
                                @click="chat.stop()"
                            />
                            <KimaButton
                                v-else
                                type="submit"
                                variant="filled"
                                icon="hugeicons:arrow-up-01"
                                title="发送"
                                aria-label="发送消息"
                                :disabled="!input.trim() || !chat.ready"
                            />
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

.error {
    align-self: flex-start;
    margin: 0;
    color: var(--kima-error);
}

/* 输入区和消息区同宽居中。 */
.dock {
    display: flex;
    flex-direction: column;
    margin-inline: var(--gutter);
    padding-bottom: max(clamp(6px, 2dvh, 20px), env(safe-area-inset-bottom));
    min-height: 0;
    max-height: 100%;
    overflow-y: auto;
}

.composer {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    min-width: 0;
    padding: 12px 12px 12px 16px;
    border: 1px solid color-mix(in srgb, var(--kima-on-surface) 9%, transparent);
    border-radius: 26px;
    background: color-mix(in srgb, var(--kima-on-surface) 5%, var(--kima-surface));
    transition: border-color 120ms ease;
}

.composer:focus-within {
    border-color: color-mix(in srgb, var(--kima-on-surface) 22%, transparent);
}

.composer-textarea {
    display: block;
    flex: 1;
    min-width: 0;
    min-height: 52px;
    max-height: 200px;
    padding: 2px;
    border: 0;
    outline: 0;
    resize: none;
    color: var(--kima-on-surface);
    background: transparent;
    font: inherit;
    font-size: 17px;
    line-height: 1.5;
    overflow-y: auto;
}

.composer-textarea::placeholder {
    color: color-mix(in srgb, var(--kima-on-surface) 55%, transparent);
}

.latest {
    margin-bottom: 8px;
    align-self: center;
    flex-shrink: 0;
}
</style>
