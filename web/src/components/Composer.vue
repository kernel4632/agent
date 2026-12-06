<!--
聊天输入框：正文、加号菜单、发送钮，有附件或多行时展开成上下两排。
形变交给 KimaMorph（morph.md §11 的官方聊天输入示例）：正文是高度通道，
加号和发送是位移通道，附件条是显隐通道；「何时算展开」写在 auto 回调里。
按钮动作随会话状态变：发送 / 停止 / 继续。加号菜单只放上传文件，会话和设置走各自扩展的壳层。
调用示例：<component :is="Components.Composer" />
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { Agent } from '../Agent'
import Icon from './Icon.vue'
import { KimaButton, KimaMenu, KimaMorph } from '@kernel4632/kima'
import { Add01Icon, ArrowUp02Icon, Cancel01Icon, PlayIcon, StopIcon, Upload04Icon } from '@hugeicons/core-free-icons'

const draft = ref('')                 // 尚未发送的正文
const files = ref<{ file: File; url?: string }[]>([])   // 附件及图片预览地址
const menu = ref(false)               // 加号菜单是否打开
const dragging = ref(false)           // 文件是否拖到了输入框上
const picker = ref<HTMLInputElement>()                 // 隐藏的系统文件选择器

// 按钮显示什么：运行中优先停止；有新内容就发送；上次停了/错了就继续；否则禁用。
const filled = computed(() => Boolean(draft.value.trim() || files.value.length))     // 空白不能发，附件可单发
const last = computed(() => Agent.state.history.at(-1))                              // 最近一条历史消息
const resumable = computed(() => !Agent.state.running && (Agent.state.stopped || last.value?.role === 'error'))
const action = computed(() => {
  if (Agent.state.running) return 'stop'
  if (filled.value) return 'send'
  if (resumable.value) return 'continue'
  return 'idle'
})

// Morph 的 auto 回调：有附件强制展开；清空就收起；其余交给实际排版（单行/多行由 textarea 的行高说了算）。
function auto() {
  if (files.value.length) return true
  if (!draft.value.trim()) return false
  return null
}

// 加号菜单：只负责上传文件。
const menuItems = [{ value: 'composer:upload', label: '上传文件', icon: Upload04Icon }]
function onMenu(value: string) { if (value === 'composer:upload') picker.value?.click() }

// --- 附件 ---
function add(list: FileList | File[] | null | undefined) {
  for (const file of Array.from(list ?? [])) {
    // 图片做预览地址，其余只留名字
    const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
    files.value.push({ file, url })
  }
  menu.value = false                              // 添加附件后关闭菜单
}
function remove(index: number) {
  const [item] = files.value.splice(index, 1)
  if (item?.url) URL.revokeObjectURL(item.url)     // 释放图片预览占用的内存
}
function paste(event: ClipboardEvent) {
  if (!event.clipboardData?.files.length) return   // 普通文字仍由浏览器粘贴
  event.preventDefault()
  add(event.clipboardData.files)
}
function drop(event: DragEvent) { dragging.value = false; add(event.dataTransfer?.files) }

// --- 发送、停止与继续 ---
function submit() {
  if (action.value === 'stop') return Agent.stop()
  if (action.value === 'continue') return Agent.continue()
  if (action.value !== 'send') return
  Agent.send(draft.value.trim(), files.value.map(item => item.file))
  draft.value = ''                                // 发送后清空草稿和附件
  for (const item of files.value) if (item.url) URL.revokeObjectURL(item.url)
  files.value = []
}
function enter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return // 输入法选字或 Shift+Enter 换行，不发送
  event.preventDefault()
  if (action.value !== 'stop') submit()           // Enter 只管发送和继续；停止留给鼠标点，防误触
}
</script>

<template>
  <KimaMorph :auto="auto" label="消息输入">
    <div class="composer" :class="{ 'is-dragging': dragging }"
      @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
      <!-- 附件条：显隐通道成员，展开时出现。 -->
      <div v-if="files.length" class="composer__files" data-morph-when="expanded" data-morph-hidden="block">
        <div v-for="(item, index) in files" :key="index" class="composer__file" :class="{ 'is-image': item.url }">
          <img v-if="item.url" :src="item.url" alt="" />
          <span v-else>{{ item.file.name }}</span>
          <KimaButton
            class="composer__remove" variant="filled" icon-only label="移除"
            @click="remove(index)"
          ><Icon :icon="Cancel01Icon" :size="14" /></KimaButton>
        </div>
      </div>
      <!-- 正文：高度通道宿主，长高由原语补间；始终同一个 textarea，焦点不丢。 -->
      <div class="composer__field-host" data-morph-height>
        <textarea v-model="draft" class="composer__field" rows="1" placeholder="有什么想做的？" aria-label="输入消息"
          @keydown.enter="enter" @paste="paste"></textarea>
      </div>
      <!-- 加号与发送：位移通道部件，展开时落到正文下方两侧。 -->
      <KimaMenu
        v-model:open="menu" class="composer__plus" :items="menuItems"
        icon-only label="更多" placement="top-start" @select="onMenu"
      >
        <template #trigger><Icon :icon="Add01Icon" :size="20" /></template>
      </KimaMenu>
      <KimaButton
        class="composer__send" :class="`is-${action}`" variant="filled" icon-only
        :disabled="action === 'idle'"
        :label="{ stop: '停止', send: '发送', continue: '继续', idle: '发送' }[action]"
        :title="action === 'continue' ? '继续' : undefined" @click="submit"
      >
        <Icon v-if="action === 'stop'" :icon="StopIcon" :size="16" />
        <Icon v-else-if="action === 'continue'" :icon="PlayIcon" :size="17" />
        <Icon v-else :icon="ArrowUp02Icon" :size="20" />
      </KimaButton>
      <input
        ref="picker" type="file" multiple hidden
        @change="add(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''"
      />
    </div>
  </KimaMorph>
</template>

<style scoped>
/* 排版全走 flex 与 morph 变量；圆角、悬停水色、菜单皮肤全归 kima。 */
.composer {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 0 13px 0 12px;
  border-radius: 29px;
  background: var(--soft);
}

.composer:focus-within { background: var(--soft-strong); }
.composer.is-dragging { background: color-mix(in srgb, var(--accent) 16%, transparent); }

.composer__files {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 14px 4px 0;
}

.composer__file {
  position: relative;
  display: flex;
  align-items: center;
  max-width: 220px;
  height: 56px;
  padding: 0 30px 0 14px;
  overflow: hidden;
  font-size: 13px;
  color: var(--muted);
}

.composer__file.is-image {
  width: 56px;
  padding: 0;
}

.composer__file img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.composer__file span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composer__remove {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 24px;
  height: 24px;
  padding: 0;
}

/* 正文：高度随内容增长，达到上限后内部滚动；焦点由整个输入框显示。 */
.composer__field-host {
  flex: 1;
  min-width: 0;
}

.composer__field {
  width: 100%;
  field-sizing: content;
  min-block-size: 1lh;
  max-block-size: 176px;
  overflow-y: auto;
  resize: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 15px;
  line-height: 1.6;
}

.composer__field:focus-visible { outline: none; }
.composer__field::placeholder { color: var(--faint); }

.composer__send {
  width: 32px;
  height: 32px;
  padding: 0;
}

/* 给 kima 的实心按钮提供强调色变量（它的公开令牌），静止/悬停/按下三态一致。 */
.composer__send:is(.is-send, .is-continue) {
  --kima-color-primary: var(--accent);
  --kima-color-on-primary: var(--on-accent);
  --kima-color-primary-hover: var(--accent-hover);
  --kima-color-primary-active: var(--accent);
}
</style>
