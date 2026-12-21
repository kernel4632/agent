<!--
TUI 聊天界面（vue-termui / OpenTUI 原生渲染）：顶栏、消息区（可滚动）、状态行、输入行。
状态全部来自 frontend 的 chat（和网页同一份数据，模组包住 chat.receive 在这里同样生效）。
import 一律从 vue-termui（不是 vue——两份 runtime 会破坏组件互通；构建里把 vue 别名到了 vue-termui）。

输入是手动的，不用 OpenTUI 的 <Input>：它在 Windows 上 IME 提交进不了自己的 buffer（v-model 一直空）。
OpenTUI 把 IME 提交的字（你、好）当作键事件经 onKeyDown 送来（拼音字母被输入法自己吃掉，不漏），
onKeyDown 把可打印字符追加进 input，用 <Text> 显示。Enter 发送，Esc 打断（空闲清空），Ctrl+C 退出。
-->
<script setup lang="ts">
import { Box, Text, computed, onKeyDown, ref, useTerminalSize } from 'vue-termui'
import { chat, config, messageText } from 'frontend'
import { base } from './base'
import { tui } from './slots'

const { width, height } = useTerminalSize()
const input = ref('')

// 消息区 = history 里给人看的部分（compact 和空消息跳过，和网页一致）。写到一半的回复（draft）单独跟在后面。
const messages = computed(() => chat.history.filter(message => message.role !== 'compact' && messageText(message)))

function send() {
    const text = input.value.trim()
    if (!text || chat.run !== null || !chat.ready) return
    input.value = ''
    void chat.send(text, base)
}

// 不是可打印文本的键名。其余（单字符、IME 提交的汉字）都当文本追加。
const SPECIAL = new Set([
    'return',
    'escape',
    'tab',
    'backspace',
    'delete',
    'up',
    'down',
    'left',
    'right',
    'home',
    'end',
    'page-up',
    'page-down',
    'insert',
])

onKeyDown(key => {
    if (key.name === 'return') send()
    else if (key.name === 'escape') {
        if (chat.run !== null) void chat.stop(base)
        else input.value = ''
    } else if (key.name === 'backspace') {
        input.value = input.value.slice(0, -1)
    } else if (key.name === 'space') {
        input.value += ' '
    } else if (!SPECIAL.has(key.name)) {
        input.value += key.name
    }
})

// 状态行：错误 > 正在跑 > 没选模型 > 快捷键提示。
const status = computed(() => {
    if (chat.error && !chat.error.kind) return chat.error.message
    if (chat.run !== null) return '正在思考… Esc 打断'
    if (!chat.ready) return '还没有选择模型，先去网页的设置里选一个'
    return 'Enter 发送 · Ctrl+C 退出'
})
</script>

<template>
    <Box flexDirection="column" :width="width" :height="height">
        <Box flexDirection="row" :paddingX="1" :gap="1">
            <Text bold>Agent</Text>
            <Text dim>{{ config.settings?.model ?? '未选择模型' }}</Text>
            <component :is="item" v-for="(item, index) in tui.header" :key="'h' + index" />
        </Box>
        <Box
            flexDirection="column"
            :flexGrow="1"
            :minHeight="0"
            border
            borderStyle="rounded"
            overflow="scroll"
            :paddingX="1"
        >
            <Box v-for="(message, index) in messages" :key="index" flexDirection="row">
                <Text v-if="message.role === 'user'" fg="cyan">&gt; </Text>
                <Text v-else-if="message.role !== 'assistant'" dim>[{{ message.role }}] </Text>
                <Text :dim="message.role !== 'user' && message.role !== 'assistant'">{{ messageText(message) }}</Text>
            </Box>
            <Text v-if="chat.draft" dim>{{ chat.draft }} █</Text>
            <component :is="item" v-for="(item, index) in tui.messages" :key="'m' + index" />
        </Box>
        <Box :paddingX="1" :gap="1">
            <Text dim>{{ status }}</Text>
            <component :is="item" v-for="(item, index) in tui.status" :key="'s' + index" />
        </Box>
        <Box :paddingX="1">
            <Text :dim="!input">&gt; {{ input || (chat.ready ? '输入消息，Enter 发送' : '还没有选择模型') }} █</Text>
        </Box>
    </Box>
</template>
