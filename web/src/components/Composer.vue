<!--
输入框，照 Grok 网页：始终与对话流同宽。单行是 58px 高、两端全圆的胶囊，只有加号、输入、发送；
一行放不下（或有附件）时加号和发送落到第二行，变成同一圆角的圆角矩形，输入区最高 176px 后在框内滚动；
一旦变成多行，要清空才收回胶囊，避免来回闪。发送在运行中变停止；输入为空而上次失败或被停下时，它就是“继续”。
两个圆钮都是 32px，交互反馈由 Kima 绘制；发送钮用本页的蓝色，停止时切换到 Kima 默认色。
正文用原生 textarea，随内容增高；外层胶囊统一画边框和焦点，不再套一层表单外观。
加号菜单交给 KimaMenu：加号图标走 trigger 插槽回本页 Icon（线宽按尺寸算，图标入口仍只有 Icon 一个），
弹层的宽高、内边距全走库默认（随视口自适应）；上传项带回形针图标（kima 0.30 起菜单条目支持 icon）。
拖拽和粘贴的文件也进到文字上方的附件区。
调用示例：<component :is="Components.Composer" />
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Agent } from '../Agent'
import Icon from './Icon.vue'
import { KimaButton, KimaMenu } from '@kernel4632/kima'
import { Add01Icon, ArrowUp02Icon, Cancel01Icon, PlayIcon, StopIcon, Upload04Icon } from '@hugeicons/core-free-icons'
import { PlusMenu } from '../Extension'

const draft = ref('')
const files = ref<{ file: File; url?: string }[]>([])
const stacked = ref(false)
const menu = ref(false)
const dragging = ref(false)
const field = ref<HTMLTextAreaElement>()
const picker = ref<HTMLInputElement>()
const composer = ref<HTMLElement>()
let resize: ResizeObserver | undefined
let layoutAnimations: Animation[] = []

const filled = computed(() => Boolean(draft.value.trim() || files.value.length))
const last = computed(() => Agent.state.history.at(-1))
const resumable = computed(() => !Agent.state.running && (Agent.state.stopped || last.value?.role === 'error'))
const action = computed(() => Agent.state.running ? 'stop' : filled.value ? 'send' : resumable.value ? 'continue' : 'idle')
const menuItems = computed(() => [{ value: 'composer:upload', label: '上传文件', icon: Upload04Icon }, ...PlusMenu.map(item => ({ value: item.id, label: item.label }))])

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

// Grid 不会给换行加动画。量出换行前后的尺寸，过渡完再把布局交还给 CSS。
watch(stacked, async (_expanded, _previous, onCleanup) => {
  const box = composer.value!
  const input = field.value!
  const parts = [input, ...box.querySelectorAll('.composer__plus, .composer__send')]
  const startHeight = box.getBoundingClientRect().height
  const starts = parts.map(element => element.getBoundingClientRect())
  // 快速反向时从画面上的当前位置接着走，而不是先跳回上一段动画的终点。
  for (const animation of layoutAnimations) animation.cancel()
  layoutAnimations = []
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let cancelled = false
  onCleanup(() => { cancelled = true })
  await nextTick()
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

function onMenu(value: string) {
  if (value === 'composer:upload') picker.value?.click()
  else PlusMenu.find(item => item.id === value)?.run()
}
function add(list: FileList | File[] | null | undefined) {
  for (const file of Array.from(list ?? [])) files.value.push({ file, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined })
  menu.value = false
  field.value?.focus()
}
function remove(index: number) {
  const [item] = files.value.splice(index, 1)
  if (item?.url) URL.revokeObjectURL(item.url)
}
function paste(event: ClipboardEvent) {
  if (!event.clipboardData?.files.length) return
  event.preventDefault()
  add(event.clipboardData.files)
}
function drop(event: DragEvent) { dragging.value = false; add(event.dataTransfer?.files) }

function submit() {
  if (action.value === 'stop') return Agent.stop()
  if (action.value === 'continue') return Agent.continue()
  if (action.value !== 'send') return
  Agent.send(draft.value.trim(), files.value.map(item => item.file))
  draft.value = ''
  for (const item of files.value) if (item.url) URL.revokeObjectURL(item.url)
  files.value = []
}
function enter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return
  event.preventDefault()
  if (action.value !== 'stop') submit()
}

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
    <div v-if="files.length" class="composer__files">
      <div v-for="(item, index) in files" :key="index" class="composer__file" :class="{ 'is-image': item.url }">
        <img v-if="item.url" :src="item.url" alt="" />
        <span v-else>{{ item.file.name }}</span>
        <KimaButton class="composer__remove" variant="filled" icon-only label="移除" @click="remove(index)"><Icon :icon="Cancel01Icon" :size="14" /></KimaButton>
      </div>
    </div>
    <textarea ref="field" v-model="draft" class="composer__field" rows="1" placeholder="有什么想做的？" aria-label="输入消息"
      @keydown.enter="enter" @paste="paste"></textarea>
    <KimaMenu v-model:open="menu" class="composer__plus" :items="menuItems" icon-only label="更多" placement="top-start" @select="onMenu">
      <template #trigger><Icon :icon="Add01Icon" :size="20" /></template>
    </KimaMenu>
    <input ref="picker" type="file" multiple hidden @change="add(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''" />
    <KimaButton class="composer__send" :class="`is-${action}`" variant="filled" icon-only :disabled="action === 'idle'"
      :label="{ stop: '停止', send: '发送', continue: '继续', idle: '发送' }[action]" :title="action === 'continue' ? '继续' : undefined" @click="submit">
      <Icon v-if="action === 'stop'" :icon="StopIcon" :size="16" />
      <Icon v-else-if="action === 'continue'" :icon="PlayIcon" :size="17" />
      <Icon v-else :icon="ArrowUp02Icon" :size="20" />
    </KimaButton>
  </div>
</template>

<style scoped>
.composer { position: relative; display: grid; grid-template-columns: 32px 1fr 32px; grid-template-areas: 'plus field send'; align-items: center; column-gap: 10px; min-height: 58px; padding: 0 12px 0 11px; border: 1px solid var(--line); border-radius: 29px; background: var(--surface); box-shadow: 0 6px 14px -8px rgba(30, 25, 15, .14); transition: border-color .15s; }
.composer:focus-within { border-color: var(--line-strong); }
.composer.is-dragging { border-color: var(--accent); }
.composer.is-stacked { grid-template-areas: 'files files files' 'field field field' 'plus . send'; grid-template-rows: auto minmax(0, 1fr) auto; align-items: end; min-height: 108px; padding: 14px 12px 12px; border-radius: var(--kima-radius-island, 22px); }
@media (prefers-reduced-motion: no-preference) {
  /* 保留尺寸限制，淡化单行与多行外壳之间的形状变化。 */
  .composer { transition: border-color .15s, border-radius .2s ease-out; }
}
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
/* 高度随正文增长，达到上限后在输入区内滚动。焦点由外层的 :focus-within 显示。 */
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
/* 加号：KimaMenu 的图标触发器收成原 32px 圆、米灰底（胶囊 58 高是 grok 实测常量，kima 无对应尺寸档）。
   min-height 必须一起压：kima 基类给 trigger 挂了 56px 的 min-height，只改 height 会被顶成 32×56 的椭圆。 */
.composer__plus { grid-area: plus; --kima-touch-target: 32px; }
.composer__plus :deep(.kima-menu__trigger) { min-height: 0; border-radius: 50%; }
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
