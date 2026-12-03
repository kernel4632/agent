<!--
聊天输入框。模板与下方 CSS 按可见区域排列：附件、加号、正文、发送。

单行：  [ 加号 | 正文 | 发送 ]
展开：  [ 附件（如有）      ]
        [ 正文             ]
        [ 加号        发送 ]

正文始终是同一个原生 textarea，最高 176px；两种排布通过 Grid 切换，动画不改变最终布局。
有附件或正文超过一行时展开，真正清空后收回，避免输入时反复跳动。
发送按钮根据会话状态变成停止或继续；菜单和按钮由 Kima 提供交互反馈。
调用示例：<component :is="Components.Composer" />
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Agent } from '../Agent'
import Icon from './Icon.vue'
import { KimaButton, KimaMenu } from '@kernel4632/kima'
import { Add01Icon, ArrowUp02Icon, Cancel01Icon, PlayIcon, StopIcon, Upload04Icon } from '@hugeicons/core-free-icons'
import { PlusMenu } from '../Extension'

// --- 草稿与界面状态 ---
const draft = ref('') // 尚未发送的正文
const files = ref<{ file: File; url?: string }[]>([]) // 附件及图片预览地址
const stacked = ref(false) // 是否展开为上下两行
const menu = ref(false) // 加号菜单是否打开
const dragging = ref(false) // 文件是否拖到了输入框上

// --- 模板里的元素 ---
const field = ref<HTMLTextAreaElement>() // 正文输入框，用于测量和恢复焦点
const picker = ref<HTMLInputElement>() // 隐藏的系统文件选择器
const composer = ref<HTMLElement>() // 整个输入框，用于测量形变前后的尺寸
let resize: ResizeObserver | undefined // 监听正文尺寸变化
let layoutAnimations: Animation[] = [] // 当前形变动画，反向切换时取消

// --- 按钮显示什么 ---
const filled = computed(() => Boolean(draft.value.trim() || files.value.length)) // 空白不能发送，附件可以单独发送
const last = computed(() => Agent.state.history.at(-1)) // 最近一条历史消息
const resumable = computed(() => !Agent.state.running && (Agent.state.stopped || last.value?.role === 'error'))
const action = computed(() => {
  if (Agent.state.running) return 'stop' // 运行时优先提供停止
  if (filled.value) return 'send' // 有新内容就发送新消息
  if (resumable.value) return 'continue' // 没有新内容时才继续上次任务
  return 'idle' // 什么也没有时禁用发送
})
const menuItems = computed(() => [
  { value: 'composer:upload', label: '上传文件', icon: Upload04Icon },
  ...PlusMenu.map(item => ({ value: item.id, label: item.label })), // 扩展登记的菜单项
])

// --- 单行还是展开 ---
// 只看浏览器排出的行高。不猜字符数，也不区分手动换行和自动折行。
function updateLayout() {
  // 展开会让输入区变宽，文字可能又排回一行；留到真正清空时再收回，防止来回跳动。
  if (!draft.value && !files.value.length) {
    stacked.value = false
    return
  }
  if (stacked.value) return
  const element = field.value
  if (!element) return
  // scrollHeight 是整数，单行高度向上取整，避免小数舍入误判。
  const singleLine = Math.ceil(parseFloat(getComputedStyle(element).lineHeight))
  stacked.value = files.value.length > 0 || element.scrollHeight > singleLine
}
// 清空一个已缩回单行的草稿不会触发尺寸变化，也要让按钮回到两侧。
watch([draft, () => files.value.length], updateLayout, { flush: 'post' })

// --- 展开与收起的过渡 ---
// Grid 不会给换行加动画。量出换行前后的尺寸，过渡完再把布局交还给 CSS。
watch(stacked, async (_expanded, _previous, onCleanup) => {
  const box = composer.value!
  const input = field.value!
  const parts = [input, ...box.querySelectorAll('.composer__plus, .composer__send')]
  const startHeight = box.getBoundingClientRect().height // 换布局前的外壳高度
  const starts = parts.map(element => element.getBoundingClientRect()) // 记下正文和按钮的位置
  // 快速反向时从画面上的当前位置接着走，而不是先跳回上一段动画的终点。
  for (const animation of layoutAnimations) animation.cancel()
  layoutAnimations = []
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let cancelled = false
  onCleanup(() => { cancelled = true })
  await nextTick() // 等 Vue 应用新的 Grid 排布，再测终点
  if (cancelled) return
  const timing = { duration: 200, easing: 'ease-out' }
  const endHeight = box.getBoundingClientRect().height
  const inputEnd = input.getBoundingClientRect()
  const inputStart = starts[0]!
  if (startHeight !== endHeight) {
    layoutAnimations.push(box.animate({ height: [`${startHeight}px`, `${endHeight}px`], minHeight: ['0px', '0px'] }, timing))
  }
  // 改真实宽高，让文字随宽度重新折行；不缩放文字，也不替换输入节点。
  layoutAnimations.push(input.animate({
    width: [`${inputStart.width}px`, `${inputEnd.width}px`],
    height: [`${inputStart.height}px`, `${inputEnd.height}px`],
  }, timing))
  // 先应用起始尺寸再量位置，避免把尺寸变化造成的位移算两遍。
  parts.forEach((element, index) => {
    const end = element.getBoundingClientRect()
    const start = starts[index]!
    const offset = `${start.left - end.left}px ${start.top - end.top}px`
    layoutAnimations.push(element.animate({ translate: [offset, '0px 0px'] }, timing))
  })
})

// --- 加号菜单与附件 ---
function onMenu(value: string) {
  if (value === 'composer:upload') picker.value?.click() // 打开系统文件选择器
  else PlusMenu.find(item => item.id === value)?.run() // 执行扩展登记的操作
}
function add(list: FileList | File[] | null | undefined) {
  for (const file of Array.from(list ?? [])) files.value.push({ file, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined })
  menu.value = false // 添加附件后关闭菜单
  field.value?.focus() // 回到正文继续输入
}
function remove(index: number) {
  const [item] = files.value.splice(index, 1)
  if (item?.url) URL.revokeObjectURL(item.url) // 释放图片预览占用的内存
}
function paste(event: ClipboardEvent) {
  if (!event.clipboardData?.files.length) return // 普通文字仍由浏览器粘贴
  event.preventDefault() // 文件交给附件列表处理
  add(event.clipboardData.files)
}
function drop(event: DragEvent) { dragging.value = false; add(event.dataTransfer?.files) }

// --- 发送、停止与继续 ---
function submit() {
  if (action.value === 'stop') return Agent.stop()
  if (action.value === 'continue') return Agent.continue()
  if (action.value !== 'send') return
  Agent.send(draft.value.trim(), files.value.map(item => item.file))
  draft.value = '' // 发送后清空草稿
  for (const item of files.value) if (item.url) URL.revokeObjectURL(item.url)
  files.value = []
}
function enter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return // 输入法选字或 Shift+Enter 换行，不发送
  event.preventDefault()
  if (action.value !== 'stop') submit()
}

// --- 页面打开与关闭 ---
onMounted(() => {
  // CSS 负责增高；这里仅在输入框尺寸变化时重新判断按钮是否需要换行。
  resize = new ResizeObserver(updateLayout)
  resize.observe(field.value!)
  if (matchMedia('(pointer: fine)').matches) field.value?.focus()
})
onBeforeUnmount(() => {
  resize?.disconnect()
  for (const animation of layoutAnimations) animation.cancel()
})
</script>

<template>
  <div ref="composer" class="composer" :class="{ 'is-stacked': stacked, 'is-dragging': dragging }"
    @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
    <!-- 上方：附件列表。每张卡片包含预览和移除按钮。 -->
    <div v-if="files.length" class="composer__files">
      <div v-for="(item, index) in files" :key="index" class="composer__file" :class="{ 'is-image': item.url }">
        <img v-if="item.url" :src="item.url" alt="" />
        <span v-else>{{ item.file.name }}</span>
        <KimaButton class="composer__remove" variant="filled" icon-only label="移除" @click="remove(index)"><Icon :icon="Cancel01Icon" :size="14" /></KimaButton>
      </div>
    </div>
    <!-- 左侧：加号菜单。展开时由 Grid 移到底部左侧。 -->
    <KimaMenu v-model:open="menu" class="composer__plus" :items="menuItems" icon-only label="更多" placement="top-start" @select="onMenu">
      <template #trigger><Icon :icon="Add01Icon" :size="20" /></template>
    </KimaMenu>
    <input ref="picker" type="file" multiple hidden @change="add(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''" />
    <!-- 中间：正文输入框。展开时独占整行。 -->
    <textarea ref="field" v-model="draft" class="composer__field" rows="1" placeholder="有什么想做的？" aria-label="输入消息"
      @keydown.enter="enter" @paste="paste"></textarea>
    <!-- 右侧：发送、停止或继续。展开时移到底部右侧。 -->
    <KimaButton class="composer__send" :class="`is-${action}`" variant="filled" icon-only :disabled="action === 'idle'"
      :label="{ stop: '停止', send: '发送', continue: '继续', idle: '发送' }[action]" :title="action === 'continue' ? '继续' : undefined" @click="submit">
      <Icon v-if="action === 'stop'" :icon="StopIcon" :size="16" />
      <Icon v-else-if="action === 'continue'" :icon="PlayIcon" :size="17" />
      <Icon v-else :icon="ArrowUp02Icon" :size="20" />
    </KimaButton>
  </div>
</template>

<style scoped>
/* --- 整个输入框：单行与展开两种布局 --- */
.composer {
  position: relative;
  display: grid;
  grid-template-columns: 32px 1fr 32px; /* 两侧按钮固定宽，中间正文占剩余空间 */
  grid-template-areas: 'plus field send';
  align-items: center;
  column-gap: 10px;
  min-height: 58px;
  padding: 0 13px 0 12px;
  border-radius: 29px;
  background: var(--soft);
}
.composer:focus-within { background: var(--soft-strong); }
.composer.is-dragging { background: color-mix(in srgb, var(--accent) 16%, transparent); }
.composer.is-stacked {
  grid-template-areas:
    'files files files'
    'field field field'
    'plus  .     send';
  grid-template-rows: auto minmax(0, 1fr) auto;
  align-items: end;
  min-height: 108px;
  padding: 14px 12px 12px;
  border-radius: var(--kima-radius-island, 22px);
}
@media (prefers-reduced-motion: no-preference) {
  /* 保留尺寸限制，淡化单行与多行外壳之间的形状变化。 */
  .composer { transition: background-color .15s, border-radius .2s ease-out; }
}
/* --- 上方：附件 --- */
.composer__files { grid-area: files; display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; padding: 0 4px; }
.composer__file { position: relative; display: flex; align-items: center; max-width: 220px; height: 56px; padding: 0 30px 0 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); font-size: 13px; color: var(--muted); }
.composer__file span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer__file.is-image { width: 56px; padding: 0; overflow: hidden; }
.composer__file img { width: 100%; height: 100%; object-fit: cover; }
.composer__remove {
  position: absolute; top: 4px; right: 4px; width: 24px; padding: 0;
  --kima-button-height-s: 24px;
  --kima-color-primary: rgb(0 0 0 / .55);
  --kima-color-primary-hover: rgb(0 0 0 / .75);
  --kima-color-primary-active: rgb(0 0 0 / .85);
  --kima-color-on-primary: #fff;
}
/* --- 左侧：加号菜单 ---
   Kima 默认最小高度大于 32px，必须同时取消最小高度才能保持圆形。 */
.composer__plus { grid-area: plus; --kima-touch-target: 32px; }
.composer__plus :deep(.kima-menu__trigger) { min-height: 0; border-radius: 50%; }

/* --- 中间：正文 ---
   高度随正文增长，达到上限后内部滚动。焦点由整个输入框显示。 */
.composer__field {
  grid-area: field;
  min-width: 0;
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
.is-stacked .composer__field { margin: 2px 0 10px; padding-inline: 4px; }
/* --- 右侧：发送、停止与继续 --- */
.composer__send { grid-area: send; width: 32px; height: 32px; min-width: 0; min-height: 0; padding: 0; }
/* 给 Kima 的实心按钮提供同一组颜色；只改静止背景会在按下时露出库的默认色。 */
.composer__send:is(.is-send, .is-continue) {
  --kima-color-primary: var(--accent);
  --kima-color-on-primary: var(--on-accent);
  --kima-color-primary-hover: var(--accent-hover);
  --kima-color-primary-active: var(--accent);
}
.composer__send.is-stop :deep(svg *) { fill: currentColor; }
</style>
