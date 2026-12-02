<!--
权限询问条：在输入框上方占自己的空间，三个 kima 胶囊按钮（拒绝 / 总是允许 / 允许）。
刷新后从快照 extras.permission 恢复还在等的请求。
-->
<script setup>
import { defineComponent, h } from 'vue'
import { kima } from './kima.js'

/** @typedef {{ requestId: string, call?: { toolName?: string, input?: unknown } }} AskItem */
const props = defineProps({
    app: { type: Object, required: true },
    asks: { type: /** @type {import('vue').PropType<AskItem[]>} */ (Array), required: true },
})
const emit = defineEmits(['answered'])

// 胶囊按钮：kima 按钮，靠 variant 分色（拒绝 tonal / 总是允许 outlined / 允许 filled）。
const Action = defineComponent({
    props: { variant: { type: String, default: 'standard' } },
    setup: (props, { slots }) => () => h(kima('KimaButton'), { variant: props.variant }, () => slots.default?.()),
})

/** @param {AskItem} item @param {boolean} allow @param {boolean} [always] */
async function answer(item, allow, always = false) {
    await props.app.api.op('permission.answer', { requestId: item.requestId, allow, always })
    emit('answered', item.requestId)
}

/** @param {AskItem} item */
function label(item) {
    const call = item.call ?? {}
    return call.toolName || '工具'
}
/** @param {AskItem} item */
function detail(item) {
    const input = item.call?.input
    try { return JSON.stringify(input, null, 2) } catch { return String(input ?? '') }
}
</script>

<template>
  <div v-if="asks.length" class="ask">
    <article v-for="item in asks" :key="item.requestId" class="ask__card">
      <h3>允许调用 {{ label(item) }}？</h3>
      <pre>{{ detail(item) }}</pre>
      <div class="ask__actions">
        <Action variant="tonal" @click="answer(item, false)">拒绝</Action>
        <Action variant="outlined" @click="answer(item, true, true)">总是允许</Action>
        <Action variant="filled" @click="answer(item, true)">允许</Action>
      </div>
    </article>
  </div>
</template>

<style scoped>
.ask { display: grid; justify-items: center; gap: 8px; margin-bottom: 12px; max-height: 40dvh; overflow-y: auto; }
.ask__card { width: min(560px, 100%); min-width: 0; background: var(--pane); border: 1px solid var(--line); border-radius: 24px; padding: 16px 16px 14px 20px; }
.ask__card h3 { margin: 0 0 8px; font-size: 15px; }
.ask__card pre { margin: 0 0 12px; max-height: 160px; overflow: auto; background: var(--soft); border-radius: 10px; padding: 10px; font-size: 12px; white-space: pre-wrap; }
.ask__actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
</style>
