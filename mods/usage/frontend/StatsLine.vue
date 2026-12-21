<!--
消息下方的统计行：只在「这条消息是 history 里最后一条 assistant 消息」且这次 run 有数据时显示，
小字灰色：步数 · tok/s · 上下文占比。数据来自 usage（frontend/index.ts 包住 chat.receive 累积）。
-->
<script setup lang="ts">
import { computed } from 'vue'
import { chat, type Message } from 'frontend'
import { usage } from './usage'

const props = defineProps<{ message: Message }>()

// 是不是最后一条 assistant 消息：从后往前找第一条 assistant，按对象认（visible 列表来自 chat.history，引用没换）。
const lastAssistant = computed(() => {
    for (let i = chat.history.length - 1; i >= 0; i--) {
        const message = chat.history[i]
        if (message.role === 'assistant') return message
    }
    return null
})

// 显示条件：是最后一条 assistant 消息，且有东西可显示（新一轮还没开始请求时全是 0，不占位）。
const show = computed(() => lastAssistant.value === props.message && (usage.steps > 0 || usage.ratio > 0))

// tok/s：总输出 token ÷ 总耗时（毫秒换秒）；还没有请求完成时是 0。
const rate = computed(() => (usage.elapsed > 0 ? Math.round(usage.output / (usage.elapsed / 1000)) : 0))
const percent = computed(() => Math.round(usage.ratio * 100))
</script>

<template>
    <div v-if="show" class="stats">{{ usage.steps }} 步 · {{ rate }} tok/s · 上下文 {{ percent }}%</div>
</template>

<style scoped>
.stats {
    align-self: flex-start; /* 消息区是 flex 纵向列表，assistant 气泡靠左，统计行跟着靠左 */
    font-size: 12px;
    color: var(--kima-on-surface-variant);
}
</style>
