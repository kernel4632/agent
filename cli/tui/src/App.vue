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
import { chat, messageReasoning, messageText } from 'frontend'
import { base } from './base'
import { tui } from './slots'

const { width, height } = useTerminalSize()
const input = ref('')

// 消息区 = history 里给人看的部分（有正文、思考或工具调用/结果的都显示）。写到一半的回复（draft）单独跟在后面。
const messages = computed(() => chat.history.filter(message => messageText(message) || messageReasoning(message)))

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
    const approval = chat.approvals[0]
    if (approval && (key.name === 'y' || key.name === 'n')) {
        void chat.approve(approval.toolCallId, key.name === 'y', key.name === 'n' ? '用户拒绝' : undefined, base)
        return
    }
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

// 状态行：错误 > 审批 > 压缩 > 重试 > 正在跑 > 没选模型 > 快捷键提示。
const status = computed(() => {
    if (chat.error) return chat.error.message
    const approval = chat.approvals[0]
    if (approval) return `工具 ${approval.toolName} 要执行：y 允许 / n 拒绝`
    if (chat.compact) return '正在压缩上下文…'
    if (chat.retry) return `请求失败：${chat.retry.message}，${Math.round(chat.retry.delay / 1000)} 秒后重试`
    if (chat.run !== null) return '正在思考… Esc 打断'
    if (!chat.ready) return '还没有选择模型，先在 config.json 里填好模型'
    return 'Enter 发送 · Ctrl+C 退出'
})
</script>

<template>
    <Box flexDirection="column" :width="width" :height="height">
        <Box flexDirection="row" :paddingX="1" :gap="1">
            <Text bold>Agent</Text>
            <Text v-if="!chat.ready" dim>未选择模型</Text>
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
            <Box v-for="(message, index) in messages" :key="index" flexDirection="column">
                <Text v-if="messageReasoning(message)" dim>思考：{{ messageReasoning(message) }}</Text>
                <Box flexDirection="row">
                    <Text v-if="message.role === 'user'" fg="cyan">&gt; </Text>
                    <Text v-else-if="message.role !== 'assistant'" dim>[{{ message.role }}] </Text>
                    <Text :dim="message.role !== 'user' && message.role !== 'assistant'">{{
                        messageText(message)
                    }}</Text>
                </Box>
            </Box>
            <Text v-if="chat.reasoning" dim>思考：{{ chat.reasoning }} █</Text>
            <Text v-if="chat.draft" dim>{{ chat.draft }} █</Text>
            <Text v-if="chat.compact" dim>
                正在压缩上下文（{{ chat.compact.reason }}）：{{ chat.compact.text || chat.compact.reasoning }} █
            </Text>
            <Text v-for="tool in chat.tools" :key="tool.toolCallId" dim>
                工具 {{ tool.toolName }}（{{ tool.status }}）{{ tool.input }} {{ tool.output }}
            </Text>
            <Text v-for="warning in chat.warnings" :key="warning" dim>警告：{{ warning }}</Text>
            <Text v-if="chat.retry" dim>
                请求失败：{{ chat.retry.message }}，{{ Math.round(chat.retry.delay / 1000) }} 秒后重试
            </Text>
            <Text v-if="chat.answer" dim>
                本次 {{ chat.answer.steps }} 步 · 输入 {{ chat.answer.usage.inputTokens }} / 输出
                {{ chat.answer.usage.outputTokens }}
            </Text>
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
