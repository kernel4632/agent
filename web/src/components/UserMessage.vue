<!--
一条用户消息：靠右的浅色气泡，附件在文字上方。下方常驻一个淡色的“编辑”（触摸没有悬停，所以不藏），改完从这条重发（之后的历史被截掉）。
调用示例：<component :is="Components.UserMessage" :message="message" />
-->
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { Message } from '@kernel4632/agent-core'
import Icon from './Icon.vue'
import { KimaButton, KimaTextarea } from '@kernel4632/kima'
import { PencilEdit01Icon } from '@hugeicons/core-free-icons'
import { Agent } from '../Agent'

const props = defineProps<{ message: Message }>()
const editing = ref(false)
const draft = ref('')
const field = ref()
const parts = computed(() => typeof props.message.content === 'string' ? [{ type: 'text', text: props.message.content }] : props.message.content as any[])
const text = computed(() => parts.value.filter(part => part.type === 'text').map(part => part.text).join('\n'))
const files = computed(() => parts.value.filter(part => part.type === 'image' || part.type === 'file'))

async function edit() {
  draft.value = text.value
  editing.value = true
  await nextTick()
  field.value?.focus()
}
function resend() {
  if (!draft.value.trim()) return
  editing.value = false
  Agent.resend(props.message.id, draft.value.trim())
}
</script>

<template>
  <div class="user" :class="{ 'is-editing': editing }">
    <div v-if="files.length" class="user__files">
      <template v-for="(file, index) in files" :key="index">
        <img v-if="file.type === 'image'" class="user__image" :src="String(file.image)" alt="" />
        <span v-else class="user__file">{{ file.filename ?? '文件' }}</span>
      </template>
    </div>
    <form v-if="editing" class="user__edit" @submit.prevent="resend">
      <KimaTextarea ref="field" v-model="draft" class="user__field" :rows="3" aria-label="编辑消息"
        @keydown.enter.exact.prevent="resend" @keydown.esc="editing = false" />
      <div class="user__actions">
        <KimaButton type="button" variant="outlined" @click="editing = false">取消</KimaButton>
        <KimaButton type="submit" variant="filled" :disabled="Agent.state.running">重新发送</KimaButton>
      </div>
    </form>
    <template v-else>
      <div v-if="text" class="user__bubble">{{ text }}</div>
      <KimaButton class="user__tool" variant="standard" icon-only label="编辑" title="编辑后重新发送" :disabled="Agent.state.running" @click="edit">
        <Icon :icon="PencilEdit01Icon" :size="16" />
      </KimaButton>
    </template>
  </div>
</template>

<style scoped>
.user { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; margin-top: 8px; }
.user__bubble { max-width: min(85%, 600px); padding: 10px 16px; border-radius: 24px; background: var(--bubble); color: var(--text); font-size: 16px; line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
.user__files { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.user__image { width: 120px; height: 120px; object-fit: cover; border-radius: 16px; border: 1px solid var(--line); }
.user__file { padding: 8px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--surface); font-size: 13px; color: var(--muted); }
/* 编辑钮：原是 32px 的隐形圆钮，kima 的 icon-only 按钮收到同一几何；颜色仍走本页的淡色档。 */
.user__tool { width: 32px; height: 32px; min-width: 0; min-height: 0; padding: 0; border-radius: 16px; color: var(--ghost); }
.user__tool:hover:not(:disabled) { color: var(--text); background: var(--hover); }
.user:hover .user__tool:enabled { color: var(--faint); }
.user__tool:disabled { visibility: hidden; }
/* 编辑表单：气泡形状由表单自己持有，KimaTextarea 只当裸输入用（皮肤收掉）。 */
.user__edit { width: 100%; padding: 12px 14px; border: 1px solid var(--line); border-radius: 24px; background: var(--surface); }
.user__field { display: block; }
.user__field :deep(.kima-textarea__surface) { border: 0; background: none; box-shadow: none; min-height: 0; }
.user__field :deep(.kima-textarea__input) { min-height: 0; padding: 0; font-size: 16px; line-height: 1.7; }
.user__field :deep(.kima-textarea__footer) { display: none; }
.user__actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
/* kima 按钮默认 40 高 / 650 字重 / 15px：收回到原来的小号胶囊。 */
.user__actions .kima-button { min-width: 0; height: 36px; min-height: 0; padding: 0 16px; font-size: 13px; font-weight: inherit; }
</style>
