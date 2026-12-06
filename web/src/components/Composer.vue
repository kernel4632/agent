<!--
聊天输入框：单行 ↔ 多行堆叠，骨架逐字移植 kima 官方 Morph 演示
（kima src/site/morph-demos/composer.vue「输入区 · 单行 ↔ 多行堆叠」，morph.md §11 即它的文档）。
两态共用同一棵节点树：原生 textarea 不在两态间重建，焦点、选区与输入法全程保持。
  横排：正文两侧让出「+」与「发送」的实测宽度，操作行压在首行；
  堆叠：正文吃满整行，操作行落到正文下方。
高度分两段：正文行数（打字，必须瞬时）由 textarea 自然高度承担；
模式切换的底部内衬走弹簧。操作行顶边永远跟着 field 底边，
模式行程只由 translate 承担——按钮与外壳底边逐帧同轨，不会先落到底部。
自动规则由 auto 回调提供：换行数 > 1 或实际折行 → 展开；清空 → 收起。
宿主业务（非官方部分，全部在 script 与按钮区）：Enter 发送 / Shift+Enter 换行、
附件条、加号菜单（上传文件）、发送/停止/继续三态随会话状态切换。
调用示例：<component :is="Components.Composer" />
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Agent } from '../Agent'
import Icon from './Icon.vue'
import { KimaButton, KimaMenu, KimaMorph } from '@kernel4632/kima'
import { Add01Icon, ArrowUp02Icon, Cancel01Icon, PlayIcon, StopIcon, Upload04Icon } from '@hugeicons/core-free-icons'

const morph = ref()                    // KimaMorph 的 ref：内容变了主动补一次测量
const textarea = ref<HTMLTextAreaElement>()
const draft = ref('')                  // 尚未发送的正文
const files = ref<{ file: File; url?: string }[]>([])   // 附件及图片预览地址
const menu = ref(false)                // 加号菜单是否打开
const dragging = ref(false)            // 文件是否拖到了输入框上
const picker = ref<HTMLInputElement>()                 // 隐藏的系统文件选择器
let composing = false                  // 输入法选字中：不测量不判定，选完再补一次

function singleLineHeight(element: HTMLTextAreaElement) {
  const style = element.ownerDocument!.defaultView!.getComputedStyle(element)
  const px = (value: string) => parseFloat(value) || 0
  return (
    (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5) +
    px(style.paddingTop) +
    px(style.paddingBottom)
  )
}

/* 业务规则留在宿主（官方原文）：换行超过一行或内容实际折行时展开，清空后收起。
 * 展开后不再按新宽度回算行数——否则会形成「展开→变宽→一行→收起→变窄→折行」的回路。 */
function autoExpand({ expanded }: { expanded: boolean }) {
  const element = textarea.value
  if (!element || composing) return null
  if (expanded) return element.value === "" && files.value.length === 0 ? false : null
  const multiline = element.value.includes("\n")
  const wrapped = element.scrollHeight > singleLineHeight(element) + 1
  return multiline || wrapped || files.value.length > 0 ? true : null
}

/* 清空时允许宽度变化也保留高度补间（正文少掉的行跟着收），
 * 打字途中撤掉 ignore：宽度一变就放弃高度补间，
 * 避免「缩到一半又被下一次按键打断」的来回跳。
 * 用 sync watcher 在 v-model 写入的同一拍改属性，measure 永远读到新值。 */
watch(
  draft,
  (value) => {
    const editor = textarea.value?.closest(".composer__editor")
    if (!editor) return
    if (value === "" && files.value.length === 0) editor.setAttribute("data-morph-reflow", "ignore")
    else editor.removeAttribute("data-morph-reflow")
  },
  { flush: "sync" },
)

/* 内容变化不一定改变尺寸（空行 → 字符），主动补一次测量让 auto 立刻判定。 */
function measure() {
  if (composing) return
  morph.value?.measure()
}

function handleInput(event: Event) {
  if ((event as InputEvent).isComposing) return
  measure()
}

function handleCompositionStart() {
  composing = true
}

function handleCompositionEnd() {
  composing = false
  nextTick(measure)
}

// --- 以下为本项目业务，非官方示例内容 ---

// 加号菜单：只负责上传文件。
const menuItems = [{ value: 'composer:upload', label: '上传文件', icon: Upload04Icon }]
function onMenu(value: string) { if (value === 'composer:upload') picker.value?.click() }

function add(list: FileList | File[] | null | undefined) {
  for (const file of Array.from(list ?? [])) {
    // 图片做预览地址，其余只留名字
    const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined
    files.value.push({ file, url })
  }
  menu.value = false                              // 添加附件后关闭菜单
  nextTick(measure)                               // 附件条出现后补测一次
}
function remove(index: number) {
  const [item] = files.value.splice(index, 1)
  if (item?.url) URL.revokeObjectURL(item.url)     // 释放图片预览占用的内存
  nextTick(measure)
}
function paste(event: ClipboardEvent) {
  if (!event.clipboardData?.files.length) return   // 普通文字仍由浏览器粘贴
  event.preventDefault()
  add(event.clipboardData.files)
}
function drop(event: DragEvent) { dragging.value = false; add(event.dataTransfer?.files) }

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

// 发送、停止与继续；Enter 只管发送和继续，Shift+Enter 换行，停止留给鼠标点（防误触）。
function submit() {
  if (action.value === 'stop') return Agent.stop()
  if (action.value === 'continue') return Agent.continue()
  if (action.value !== 'send') return
  Agent.send(draft.value.trim(), files.value.map(item => item.file))
  draft.value = ''                                // 发送后清空草稿和附件
  for (const item of files.value) if (item.url) URL.revokeObjectURL(item.url)
  files.value = []
  nextTick(() => { measure(); textarea.value?.focus() })
}
function enter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return
  event.preventDefault()
  if (action.value !== 'stop') submit()
}

const labels: Record<string, string> = { stop: '停止', send: '发送', continue: '继续', idle: '发送' }
</script>

<template>
  <KimaMorph
    ref="morph"
    class="composer__island"
    :auto="autoExpand"
    label="消息输入区"
    @click="textarea?.focus()"
  >
    <div class="composer__field" data-morph-part="field">
      <!-- 附件条（本项目业务）：显隐通道成员，有附件才在排版里。 -->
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
      <div
        class="composer__editor"
        data-morph-height
        data-morph-grow="instant"
        data-morph-reflow="ignore"
      >
        <div
          class="composer__editor-inner"
          data-morph-part="editor"
          data-morph-anchor
          data-morph-height-source
        >
          <textarea
            ref="textarea"
            v-model="draft"
            class="composer__input"
            rows="1"
            placeholder="有什么想做的？"
            aria-label="消息"
            @input="handleInput"
            @keydown.enter="enter"
            @paste="paste"
            @compositionstart="handleCompositionStart"
            @compositionend="handleCompositionEnd"
          ></textarea>
        </div>
      </div>

      <div class="composer__actions" data-morph-part="row">
        <div class="composer__leading" data-morph-part="leading">
          <KimaMenu
            v-model:open="menu" :items="menuItems"
            icon-only label="上传文件" placement="top-start" @select="onMenu"
          >
            <template #trigger><Icon :icon="Add01Icon" :size="20" /></template>
          </KimaMenu>
        </div>
        <div class="composer__ending" data-morph-part="actions">
          <KimaButton
            class="composer__send" :class="`is-${action}`" variant="filled" icon-only
            :disabled="action === 'idle'"
            :label="labels[action]"
            :title="action === 'continue' ? '继续' : undefined" @click="submit"
          >
            <Icon v-if="action === 'stop'" :icon="StopIcon" :size="16" />
            <Icon v-else-if="action === 'continue'" :icon="PlayIcon" :size="17" />
            <Icon v-else :icon="ArrowUp02Icon" :size="20" />
          </KimaButton>
        </div>
      </div>
    </div>
    <input
      ref="picker" type="file" multiple hidden
      @change="add(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''"
    />
  </KimaMorph>
</template>

<style scoped>
/* === 输入岛与两态布局：官方 composer.vue 逐字移植（SCSS 摊平，类名去掉 morph-demo 外壳）。
 * 官方把 KimaMorph 根节点当输入岛：边框、底色、字体全走 kima 的输入令牌，聚焦是边框加深不是底色变化。
 * 本项目业务只有三处：is-dragging 拖拽边框高亮、附件条、发送钮尺寸。 === */
.composer__island {
  --composer-gap: var(--kima-space-2);
  --composer-padding: var(--kima-space-3);
  --composer-line: var(--kima-line-height-compact);
  --composer-row: var(--kima-control-height-xl);
  --composer-spring: var(--kima-spring-spatial-m3-close);
  --kima-morph-spring: var(--composer-spring);

  padding: var(--composer-padding);
  border: var(--kima-outline-width) solid var(--kima-color-input-border);
  border-radius: var(--kima-radius-island);
  background: var(--kima-color-layer-2);
  color: var(--kima-color-on-surface);
  font-family: var(--kima-font-family);
}

.composer__island:focus-within { border-color: var(--kima-color-input-border-focus); }
.composer__island.is-dragging { border-color: var(--accent); }   /* 本项目业务：文件拖到框上时边框亮强调色 */

/* 根节点就是输入岛：内衬里留出操作行的位置，展开时底部让位。
 * 高度 = 正文实际高度（增长瞬时跟随）+ 底部内衬补间；宽度与模式位移共用同一颗弹簧。
 * 正文保留 data-morph-height：增长不补间（打字不能等），收缩补间
 * 让清空时少掉的那一行也平滑收起，而不是一帧塌下去。 */
.composer__island[data-morph-ready] {
  transition:
    padding-block-end var(--kima-morph-spring),
    border-color var(--kima-duration-effects) var(--kima-curve-standard);
}

.composer__island[data-morph-expanded='true'] {
  padding-block-end: calc(
    var(--composer-padding) + var(--kima-morph-row-height, 0px) + var(--composer-gap)
  );
}

.composer__field {
  position: relative;
  min-width: 0;
}

/* 正文左右让位 = 操作区实测宽度 + gap，margin 的逐帧插值就是正文宽度的逐帧变化。
 * 展开态把两侧让位归零，正文吃满整行。 */
.composer__editor {
  min-width: 0;
  margin-inline-start: calc(var(--kima-morph-leading-width, 0px) + var(--composer-gap));
  margin-inline-end: calc(var(--kima-morph-actions-width, 0px) + var(--composer-gap));
}

.composer__island[data-morph-ready] .composer__editor {
  transition:
    margin-inline-start var(--kima-morph-spring),
    margin-inline-end var(--kima-morph-spring);
}

.composer__island[data-morph-expanded='true'] .composer__editor {
  margin-inline-start: 0;
  margin-inline-end: 0;
}

.composer__editor-inner {
  min-width: 0;
}

/* 原生 textarea：rows=1，内容自己长高（field-sizing），不写两态高度。 */
.composer__input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-height: calc(var(--composer-row) * 5);
  margin: 0;
  padding-block: calc((var(--composer-row) - var(--composer-line)) / 2);
  padding-inline: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--kima-font-size-chrome);
  font-weight: var(--kima-font-weight-regular);
  line-height: var(--composer-line);
  field-sizing: content;
  resize: none;
  overflow-y: auto;
}

.composer__input::placeholder {
  color: var(--kima-color-on-surface-variant);
  opacity: 1;
}

/* 操作行压在正文首行；展开时落到正文下方。
 * 按钮顶边永远从 field 底边起算（100% + gap），只让 translate 承担模式行程：
 *   收起 = translate 负向抵消「一行控件高 + gap」，视觉位置回到首行；
 *   展开 = translate 归零，落到正文下方。
 * 这样正文行数变化（field 高度）与按钮同一帧到位，
 * 模式切换的 48px 与底部内衬共用同一条弹簧，按钮和外壳底边始终同轨。
 * 清空时正文收缩补间 20/40px、内衬与 translate 同曲线，
 * 三条通道一起收，不会先塌一截再追。 */
.composer__actions {
  position: absolute;
  z-index: 2;
  inset-inline: 0;
  inset-block-start: calc(100% + var(--composer-gap));
  translate: 0 calc(-1 * (var(--composer-row) + var(--composer-gap)));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--composer-gap);
  min-width: 0;
  pointer-events: none;
}

.composer__island[data-morph-ready] .composer__actions {
  transition: translate var(--kima-morph-spring);
}

.composer__island[data-morph-expanded='true'] .composer__actions {
  translate: 0 0;
}

.composer__leading,
.composer__ending {
  display: flex;
  align-items: center;
  flex: none;
  min-width: 0;
  pointer-events: auto;
}

/* === 本项目业务：附件条与发送钮的尺寸；按钮皮肤本身走 KimaButton。 === */
.composer__files {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 4px 10px;
}

.composer__file {
  position: relative;
  display: flex;
  align-items: center;
  max-width: 220px;
  height: 56px;
  padding: 0 30px 0 14px;
  overflow: hidden;
  border-radius: 14px;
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

@media (prefers-reduced-motion: reduce) {
  .composer__island[data-morph-ready],
  .composer__island .composer__editor,
  .composer__island .composer__actions {
    transition-duration: 0s;
    transition-delay: 0s;
  }
}
</style>
