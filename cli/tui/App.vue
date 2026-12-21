<!--
TUI 聊天界面（全屏备屏）：顶栏、消息区（ScrollBox，自动贴底）、输入框、状态行。
状态全部来自 frontend 的 chat（和网页同一份数据，模组包住 chat.receive 在这里同样生效），本文件只管排版和键鼠。
键：Enter 发送；Shift/Alt/Ctrl+Enter 换行；Esc 打断正在跑的回复（空闲时清空输入）；Ctrl+C 退出（挂载选项）。
鼠标：滚轮滚消息区（见 mouse.ts）。
-->
<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { Box, Text, useInput, useLayoutSize } from '@vue-tui/runtime'
import { ScrollBox, Spinner } from '@vue-tui/components'
import { chat, config, messageText } from 'frontend'
import { base } from './base'
import { useMouse } from './mouse'

const { height } = useLayoutSize()
const rows = computed(() => (Number.isFinite(height.value) ? height.value : 24))
const input = ref('')
const scroll = useTemplateRef('scroll')

// 消息区 = history 里给人看的部分（compact 和空消息跳过，和网页一致）。写到一半的回复（draft）单独跟在后面。
const messages = computed(() => chat.history.filter(message => message.role !== 'compact' && messageText(message)))
const inputLines = computed(() => input.value.split('\n'))

function send() {
    const text = input.value.trim()
    if (!text || chat.run !== null || !chat.ready) return
    input.value = ''
    void chat.send(text, base)
}

useInput(event => {
    if (event.type === 'text' || event.type === 'paste') {
        input.value += event.text
        return
    }
    if (event.type !== 'key') return
    const key = event.key
    if (key.name === 'enter') {
        if (key.shift || key.alt || key.ctrl) input.value += '\n'
        else send()
    } else if (key.name === 'backspace') {
        input.value = input.value.slice(0, -1)
    } else if (key.name === 'escape') {
        if (chat.run !== null) void chat.stop(base)
        else input.value = ''
    }
})

useMouse(event => {
    if (event.kind === 'wheel-up') scroll.value?.scrollByLines(-3)
    else if (event.kind === 'wheel-down') scroll.value?.scrollByLines(3)
})

// 状态行的内容：错误 > 正在跑 > 没选模型 > 快捷键提示。
const status = computed(() => {
    if (chat.error && !chat.error.kind) return chat.error.message
    if (chat.run !== null) return '正在思考… Esc 打断'
    if (!chat.ready) return '还没有选择模型，先去网页的设置里选一个'
    return 'Enter 发送 · Shift+Enter 换行 · Ctrl+C 退出'
})
</script>

<template>
    <Box flexDirection="column" :height="rows">
        <Box :paddingX="1" :gap="1">
            <Text bold>Agent</Text>
            <Text dimColor>{{ config.settings?.model ?? '未选择模型' }}</Text>
        </Box>
        <Box flexDirection="column" :flexGrow="1" :minHeight="0" borderStyle="round" :paddingX="1">
            <ScrollBox ref="scroll">
                <Box v-for="(message, index) in messages" :key="index" flexDirection="row">
                    <Text v-if="message.role === 'user'" color="cyan">&gt; </Text>
                    <Text v-else-if="message.role !== 'assistant'" dimColor>[{{ message.role }}] </Text>
                    <Text :dimColor="message.role !== 'user' && message.role !== 'assistant'">
                        {{ messageText(message) }}
                    </Text>
                </Box>
                <Text v-if="chat.draft" dimColor>{{ chat.draft }} █</Text>
            </ScrollBox>
        </Box>
        <Box borderStyle="round" :paddingX="1" flexDirection="column">
            <Text v-for="(line, index) in inputLines" :key="index">
                {{ index === 0 ? '> ' : '  ' }}{{ line }}{{ index === inputLines.length - 1 ? '█' : '' }}
            </Text>
        </Box>
        <Box :paddingX="1" :gap="1">
            <Spinner v-if="chat.run !== null" type="dots" />
            <Text
                :color="chat.error && !chat.error.kind ? 'red' : undefined"
                :dimColor="chat.run === null && !(chat.error && !chat.error.kind)"
            >
                {{ status }}
            </Text>
        </Box>
    </Box>
</template>
