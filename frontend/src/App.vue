<!--
单会话聊天界面：顶栏、消息列表、输入框，以及 ui.aside 不为空时的右侧栏。
顶栏右侧和右侧栏只渲染 ui 里放进来的组件，默认是空的。
-->
<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { chat, ui, type Message } from './app'

const input = ref('')
const list = ref<HTMLElement>()

// 把一条消息里给人看的部分拼成文字：正文、工具调用、工具结果。
function textOf(message: Message) {
    if (typeof message.content === 'string') return message.content
    if (!Array.isArray(message.content)) return ''
    return message.content
        .map((part: any) => {
            if (part.type === 'text') return part.text
            if (part.type === 'tool-call') return `调用工具 ${part.toolName}`
            if (part.type === 'tool-result') {
                return `${part.toolName} 返回：${JSON.stringify(part.output?.value ?? part.output)}`
            }
            return ''
        })
        .filter(Boolean)
        .join('\n')
}

function submit() {
    const text = input.value.trim()
    if (!text || chat.run !== null || !chat.ready) return
    input.value = ''
    void chat.send(text)
}

function enter(event: KeyboardEvent) {
    if (event.isComposing || event.shiftKey) return
    event.preventDefault()
    submit()
}

watch(
    () => [chat.history.length, chat.draft],
    () => nextTick(() => list.value?.scrollTo({ top: list.value.scrollHeight })),
)
</script>

<template>
    <div class="shell">
        <header class="header">
            <strong>Agent</strong>
            <div class="header__tools">
                <component :is="item" v-for="(item, index) in ui.header" :key="index" />
            </div>
        </header>
        <div class="body">
            <main class="chat">
                <div ref="list" class="messages">
                    <p v-if="!chat.history.length && !chat.draft" class="empty">有什么想做的？</p>
                    <template v-for="(message, index) in chat.history" :key="message.id ?? index">
                        <div
                            v-if="message.role !== 'compact' && textOf(message)"
                            class="message"
                            :class="`message--${message.role}`"
                        >
                            {{ textOf(message) }}
                        </div>
                    </template>
                    <div v-if="chat.draft" class="message message--assistant">{{ chat.draft }}</div>
                    <div v-if="chat.error && !chat.error.kind" class="message message--error">
                        {{ chat.error.message }}
                    </div>
                </div>
                <form class="composer" @submit.prevent="submit">
                    <textarea
                        v-model="input"
                        rows="1"
                        :placeholder="
                            chat.ready ? '输入消息，Enter 发送，Shift+Enter 换行' : '还没有选择模型，先去设置里选一个'
                        "
                        @keydown.enter="enter"
                    />
                    <button v-if="chat.run !== null" type="button" @click="chat.stop()">停止</button>
                    <button
                        v-else
                        type="submit"
                        :disabled="!input.trim() || !chat.ready"
                        :title="chat.ready ? '' : '还没有选择模型'"
                    >
                        发送
                    </button>
                </form>
            </main>
            <aside v-if="ui.aside.length" class="aside">
                <component :is="item" v-for="(item, index) in ui.aside" :key="index" />
            </aside>
        </div>
    </div>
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
        sans-serif;
    color: #1f1f1f;
    background: #f7f7f5;
}
</style>

<style scoped>
.shell {
    display: flex;
    flex-direction: column;
    height: 100vh;
}

.header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px;
    border-bottom: 1px solid #e4e4e0;
}

.header__tools {
    display: flex;
    align-items: center;
    gap: 8px;
}

.body {
    display: flex;
    flex: 1;
    min-height: 0;
}

.chat {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
}

.messages {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    overflow-y: auto;
}

.empty {
    margin: auto;
    color: #8a8a85;
}

.message {
    max-width: 75%;
    padding: 8px 12px;
    border-radius: 12px;
    white-space: pre-wrap;
    line-height: 1.5;
}

.message--user {
    align-self: flex-end;
    background: #e6e6e1;
}

.message--assistant {
    align-self: flex-start;
    background: #fff;
}

.message--tool {
    align-self: flex-start;
    font-size: 13px;
    color: #6b6b66;
}

.message--error {
    align-self: flex-start;
    color: #c2362b;
}

.composer {
    display: flex;
    gap: 8px;
    padding: 12px 16px;
    border-top: 1px solid #e4e4e0;
}

.composer textarea {
    flex: 1;
    padding: 10px 12px;
    border: 1px solid #d4d4cf;
    border-radius: 10px;
    font: inherit;
    resize: none;
    field-sizing: content;
    max-height: 200px;
}

.composer button {
    padding: 0 18px;
    border: 0;
    border-radius: 10px;
    font: inherit;
    color: #fff;
    background: #1f1f1f;
    cursor: pointer;
}

.composer button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}

.aside {
    width: 280px;
    padding: 16px;
    border-left: 1px solid #e4e4e0;
    overflow-y: auto;
}
</style>
