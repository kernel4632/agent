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
const editing = ref(false)           // 是否处于编辑态
const draft = ref('')                // 编辑中的正文
const field = ref()
// 消息内容统一成片段数组：纯字符串就是一条文字片段
const parts = computed(() => typeof props.message.content === 'string'
  ? [{ type: 'text', text: props.message.content }]
  : props.message.content as any[])
// 正文 = 各文字块拼起来；附件 = 图片和文件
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
  Agent.resend(props.message.id, draft.value.trim())      // 从这条重发：之后的历史被截掉
}
</script>

<template>
  <div class="user">
    <!-- 附件在文字上方：图片缩略，文件名条。 -->
    <div v-if="files.length" class="user__files">
      <template v-for="(file, index) in files" :key="index">
        <img v-if="file.type === 'image'" class="user__image" :src="String(file.image)" alt="" />
        <span v-else class="user__file">{{ file.filename ?? '文件' }}</span>
      </template>
    </div>
    <!-- 编辑态：表单替代气泡，改完从这条重发。 -->
    <form v-if="editing" class="user__edit" @submit.prevent="resend">
      <KimaTextarea ref="field" v-model="draft" class="user__field" :rows="3" aria-label="编辑消息"
        @keydown.enter.exact.prevent="resend" @keydown.esc="editing = false" />
      <div class="user__actions">
        <KimaButton type="button" variant="outlined" @click="editing = false">取消</KimaButton>
        <KimaButton type="submit" variant="filled" :disabled="Agent.state.running || !draft.trim()">重新发送</KimaButton>
      </div>
    </form>
    <template v-else>
      <div v-if="text" class="user__bubble">{{ text }}</div>
      <KimaButton
        class="user__tool" variant="standard" icon-only label="编辑"
        title="编辑后重新发送" :disabled="Agent.state.running" @click="edit"
      >
        <Icon :icon="PencilEdit01Icon" :size="16" />
      </KimaButton>
    </template>
  </div>
</template>

<style scoped>
/* 排版走 flex：气泡靠右，其余跟随其后。 */
.user {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}

.user__bubble {
  max-width: min(85%, 600px);
  padding: 10px 16px;
  border-radius: 24px;
  background: var(--bubble);
  color: var(--text);
  font-size: 16px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.user__files {
  display: flex;
  max-width: 100%;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.user__image {
  width: 120px;
  height: 120px;
  object-fit: cover;
  border-radius: 16px;
  border: 1px solid var(--line);
}

.user__file {
  min-width: 0;
  overflow-wrap: anywhere;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 13px;
  color: var(--muted);
}

.user__tool { color: var(--ghost); }
.user:hover .user__tool:enabled { color: var(--faint); }
.user__tool:disabled { visibility: hidden; }

/* 编辑表单铺满整行，KimaTextarea 裸用当输入。 */
.user__edit {
  width: 100%;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 24px;
  background: var(--surface);
}

.user__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}
</style>
