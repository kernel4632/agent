<!--
聊天输入框：单行 ↔ 多行堆叠，骨架照 kima 官方 morph composer 演示（morph.md §11）；按钮定宽 40px，让位与位移都是常数 48px。
自动：换行/折行 → 展开，清空 → 收起，展开后不回算；业务：「+」上传菜单、三态发送、附件点删、Enter 发送。
调用示例：<component :is="Components.Composer" />
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Agent } from '../Agent'
import Icon from './Icon.vue'
import { KimaButton, KimaMenu, KimaMorph } from '@kernel4632/kima'
import { ArrowUp02Icon, PlayIcon, PlusIcon, StopIcon, Upload04Icon } from '@hugeicons/core-free-icons'
const morph = ref()
const textarea = ref<HTMLTextAreaElement>()
const picker = ref<HTMLInputElement>()
const draft = ref('')
const files = ref<File[]>([])
const composing = ref(false)   // 输入法选字中：不测量不判定
const menuItems = [{ value: 'upload', label: '上传文件', icon: Upload04Icon }]
const states = { stop: ['停止', StopIcon], send: ['发送', ArrowUp02Icon], continue: ['继续', PlayIcon], idle: ['发送', ArrowUp02Icon] } as const
// 运行中优先停止；有新内容就发送；上次停了或错了就继续；否则禁用。
const action = computed(() => {
  if (Agent.state.running) return 'stop' as const
  if (draft.value.trim() || files.value.length) return 'send' as const
  const last = Agent.state.history.at(-1)
  return Agent.state.stopped || last?.role === 'error' ? 'continue' as const : 'idle' as const
})
// 换行或折行 → 展开；清空 → 收起；展开后不回算，否则变宽又判成一行。
function auto({ expanded }: { expanded: boolean }) {
  const element = textarea.value
  if (!element || composing.value) return null
  if (expanded) return element.value === '' && !files.value.length ? false : null
  return element.value.includes('\n') || element.scrollHeight > 40 || files.value.length > 0 ? true : null
}
// 清空时保留高度补间（正文少掉的行平滑收起），打字途中撤掉。
watch(draft, value => {
  textarea.value?.closest('.composer__editor')?.toggleAttribute('data-morph-reflow', value === '' && !files.value.length)
  if (!composing.value) morph.value?.measure()
}, { flush: 'sync' })
watch(files, () => nextTick(() => morph.value?.measure()), { deep: true })
function add(list: FileList | File[] | null | undefined) {
  files.value.push(...Array.from(list ?? []))
}
function paste(event: ClipboardEvent) {
  if (!event.clipboardData?.files.length) return
  event.preventDefault()
  add(event.clipboardData.files)
}
function submit() {
  if (action.value === 'stop') return Agent.stop()
  if (action.value === 'continue') return Agent.continue()
  if (action.value !== 'send') return
  Agent.send(draft.value.trim(), files.value)
  draft.value = ''
  files.value = []
  nextTick(() => { morph.value?.measure(); textarea.value?.focus() })
}
function enter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return
  event.preventDefault()
  if (action.value !== 'stop') submit()
}
</script>
<template>
  <KimaMorph ref="morph" class="composer" :auto="auto" label="消息输入" @click.self="textarea?.focus()" @drop.prevent="add($event.dataTransfer?.files)">
    <div v-if="files.length" class="composer__files">
      <KimaButton v-for="(file, index) in files" :key="index" variant="tonal" :title="`移除 ${file.name}`" @click="files.splice(index, 1)">{{ file.name }}</KimaButton>
    </div>
    <div class="composer__editor" data-morph-height data-morph-reflow="ignore" @click="textarea?.focus()">
      <textarea ref="textarea" v-model="draft" class="composer__input" rows="1" placeholder="有什么想做的？" aria-label="消息"
        @input="morph?.measure()" @keydown.enter="enter" @paste="paste"
        @compositionstart="composing = true" @compositionend="composing = false; nextTick(() => morph?.measure())"></textarea>
    </div>
    <div class="composer__actions">
      <KimaMenu class="composer__plus" :items="menuItems" icon-only label="上传文件" placement="top-start" @select="picker?.click()">
        <template #trigger><Icon :icon="PlusIcon" :size="18" /></template>
      </KimaMenu>
      <KimaButton class="composer__send" icon-only :disabled="action === 'idle'" :label="states[action][0]" @click="submit">
        <Icon :icon="states[action][1]" :size="18" />
      </KimaButton>
    </div>
    <input ref="picker" type="file" multiple hidden @change="add(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''" />
  </KimaMorph>
</template>
<style scoped>
.composer {
  position: relative;
  padding: var(--kima-space-3);
  border: var(--kima-outline-width) solid var(--kima-color-input-border);
  border-radius: var(--kima-radius-island);
  background: var(--kima-color-layer-2);
  transition: padding-block-end var(--kima-spring-spatial-m3-close), border-color var(--kima-duration-effects) var(--kima-curve-standard);
}
.composer:focus-within {
  border-color: var(--kima-color-input-border-focus);
}
/* 展开：底部让出操作行（40px 按钮 + 8px 间距）；正文两侧 48px = 按钮 40 + 间距 8。 */
.composer[data-morph-expanded='true'] {
  padding-block-end: 60px;
}
.composer__editor {
  margin-inline: 48px;
  transition: margin-inline var(--kima-spring-spatial-m3-close);
}
.composer[data-morph-expanded='true'] .composer__editor {
  margin-inline: 0;
}
/* 原生 textarea：内容自己长高，不写两态高度。 */
.composer__input {
  all: unset;
  display: block;
  width: 100%;
  padding-block: 10px;
  line-height: 20px;
  field-sizing: content;
  max-height: 200px;
}
/* 操作行：收起时压在正文首行，展开时落到正文下方。 */
.composer__actions {
  position: absolute;
  inset-inline: var(--kima-space-3);
  inset-block-start: var(--kima-space-3);
  display: flex;
  justify-content: space-between;
  pointer-events: none;
  transition: inset-block-start var(--kima-spring-spatial-m3-close);
}
.composer[data-morph-expanded='true'] .composer__actions {
  inset-block-start: calc(100% - var(--kima-space-3) - var(--kima-control-height-xl));
}
/* 「+」压成 40px 正圆；发送钮 40px 正圆 + 强调色。 */
.composer__plus :deep(.kima-menu__trigger) {
  --kima-touch-target: var(--kima-control-height-xl);
  min-height: 0;
  border-radius: var(--kima-radius-full);
  background: var(--kima-color-layer-3);
  color: var(--kima-color-on-surface-variant);
  pointer-events: auto;
}
.composer__send {
  --kima-button-min-width: var(--kima-control-height-xl);
  --kima-color-primary: var(--accent);
  --kima-color-on-primary: var(--on-accent);
  pointer-events: auto;
}
.composer__files {
  display: flex;
  flex-wrap: wrap;
  gap: var(--kima-space-2);
}
</style>
