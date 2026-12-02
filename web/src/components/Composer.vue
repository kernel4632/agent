<!--
输入框，照 Grok 网页：始终与对话流同宽。单行是 58px 高、两端全圆的胶囊，只有加号、输入、发送；
一行放不下（或有附件）时加号和发送落到第二行，变成同一圆角的圆角矩形，输入区最高 176px 后在框内滚动；
一旦变成多行，要清空才收回胶囊，避免来回闪。发送在运行中变停止；输入为空而上次失败或被停下时，它就是“继续”。
两个圆钮照 grok.com 实测：都是 32px 圆、20px 图标，状态切换没有过渡（颜色瞬间变）；
空着时发送钮是聊天底色的圆（不是透明），有字时实心蓝 #1084fe，悬停变亮。
输入本体换成 KimaTextarea（自动增高、176px 封顶后内部滚动，与这里的上限同值），“换成两行布局”的测量仍在本页。
加号菜单交给 KimaMenu：加号图标走 trigger 插槽回本页 Icon（线宽按尺寸算，图标入口仍只有 Icon 一个），
弹层的宽高、内边距全走库默认（随视口自适应）；上传项带回形针图标（kima 0.30 起菜单条目支持 icon）。
拖拽和粘贴的文件也进到文字上方的附件区。
调用示例：<component :is="Components.Composer" />
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Agent } from '../Agent'
import Icon from './Icon.vue'
import { KimaButton, KimaMenu, KimaTextarea } from '@kernel4632/kima'
import { Add01Icon, ArrowUp02Icon, Cancel01Icon, PlayIcon, StopIcon, Upload04Icon } from '@hugeicons/core-free-icons'
import { PlusMenu } from '../Extension'

const draft = ref('')
const files = ref<{ file: File; url?: string }[]>([])
const stacked = ref(false)
const menu = ref(false)
const dragging = ref(false)
const field = ref()
const picker = ref<HTMLInputElement>()
const root = ref<HTMLElement>()

const filled = computed(() => Boolean(draft.value.trim() || files.value.length))
const last = computed(() => Agent.state.history.at(-1))
const resumable = computed(() => !Agent.state.running && (Agent.state.stopped || last.value?.role === 'error'))
const action = computed(() => Agent.state.running ? 'stop' : filled.value ? 'send' : resumable.value ? 'continue' : 'idle')
const menuItems = computed(() => [{ value: 'composer:upload', label: '上传文件', icon: Upload04Icon }, ...PlusMenu.map(item => ({ value: item.id, label: item.label }))])

// 量一下：胶囊里放不下就换成两行布局；多行布局只在清空后收回。
// 高度本身不再管——KimaTextarea 自动增高（封顶 176 与本设计同值），这里只判“还是不是单行”：
// 内容高超过当前可视高（单行 24px）就说明换行了，与迁移前同一条判式。
function measure() {
  const element = root.value?.querySelector('textarea')
  if (!element) return
  if (!filled.value) stacked.value = false
  else if (!stacked.value && (files.value.length || draft.value.includes('\n') || element.scrollHeight > element.clientHeight + 2)) stacked.value = true
}
watch([draft, () => files.value.length], measure, { flush: 'post' })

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

onMounted(() => { window.addEventListener('resize', measure); if (matchMedia('(pointer: fine)').matches) field.value?.focus() })
onBeforeUnmount(() => window.removeEventListener('resize', measure))
</script>

<template>
  <div ref="root" class="composer" :class="{ 'is-stacked': stacked, 'is-dragging': dragging }"
    @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
    <div v-if="files.length" class="composer__files">
      <div v-for="(item, index) in files" :key="index" class="composer__file" :class="{ 'is-image': item.url }">
        <img v-if="item.url" :src="item.url" alt="" />
        <span v-else>{{ item.file.name }}</span>
        <KimaButton class="composer__remove" variant="standard" icon-only label="移除" @click="remove(index)"><Icon :icon="Cancel01Icon" :size="14" /></KimaButton>
      </div>
    </div>
    <KimaTextarea ref="field" v-model="draft" class="composer__field" :rows="1" placeholder="有什么想做的？" aria-label="输入消息"
      @keydown.enter="enter" @paste="paste" />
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
.composer.is-stacked { grid-template-columns: 32px 1fr 32px; grid-template-areas: 'files files files' 'field field field' 'plus . send'; align-items: end; row-gap: 0; min-height: 108px; padding: 14px 12px 12px; }
.composer__files { grid-area: files; display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; padding: 0 4px; }
.composer__file { position: relative; display: flex; align-items: center; max-width: 220px; height: 56px; padding: 0 30px 0 14px; border: 1px solid var(--line); border-radius: 14px; background: var(--bg); font-size: 13px; color: var(--muted); }
.composer__file span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer__file.is-image { width: 56px; padding: 0; overflow: hidden; }
.composer__file img { width: 100%; height: 100%; object-fit: cover; }
.composer__remove { position: absolute; top: 4px; right: 4px; width: 24px; height: 24px; min-width: 0; min-height: 0; padding: 0; border-radius: 50%; background: rgba(0, 0, 0, .55); color: #fff; }
.composer__remove:hover:not(:disabled) { background: rgba(0, 0, 0, .75); color: #fff; }
/* 输入本体：胶囊的形状由外壳持有，KimaTextarea 只当裸输入用（皮肤收掉），自动增高到 176 封顶。 */
.composer__field { grid-area: field; align-self: center; }
.composer__field :deep(.kima-textarea__surface) { border: 0; background: none; box-shadow: none; min-height: 0; }
.composer__field :deep(.kima-textarea__input) { min-height: 24px; padding: 0; font-size: 15px; line-height: 24px; }
.composer__field :deep(.kima-textarea__footer) { display: none; }
.is-stacked .composer__field { align-self: start; margin: 2px 0 10px; }
.is-stacked .composer__field :deep(.kima-textarea__input) { padding: 0 4px; }
/* 加号：KimaMenu 的图标触发器收成原 32px 圆、米灰底（胶囊 58 高是 grok 实测常量，kima 无对应尺寸档）。
   min-height 必须一起压：kima 基类给 trigger 挂了 56px 的 min-height，只改 height 会被顶成 32×56 的椭圆。 */
.composer__plus { grid-area: plus; min-width: 0; }
.composer__plus :deep(.kima-menu__trigger) { width: 32px; min-width: 32px; height: 32px; min-height: 0; padding: 0; border-radius: 50%; background: var(--soft-strong); color: var(--text); }
.composer__plus :deep(.kima-menu__trigger:hover:not(:disabled)) { background: var(--soft-hover); }
/* 发送 / 停止 / 继续 / 空档：三态颜色仍是本页设计（蓝 / 墨 / 蓝），几何收成 32px 圆（同上，成对的圆钮要对称）。 */
.composer__send { grid-area: send; width: 32px; height: 32px; min-width: 0; min-height: 0; padding: 0; border-radius: 50%; background: var(--accent); color: var(--on-accent); }
.composer__send:hover:not(:disabled) { background: var(--accent-hover); }
.composer__send.is-idle, .composer__send.is-idle:disabled { background: var(--bg); color: var(--faint); cursor: default; }
.composer__send.is-stop, .composer__send.is-stop:hover:not(:disabled) { background: var(--primary); color: var(--on-primary); }
.composer__send.is-stop :deep(svg *) { fill: currentColor; }
</style>
