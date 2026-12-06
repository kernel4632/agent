<!--
聊天输入框：单行时正文给两侧按钮让位，多行（回车换行或实际折行）时展开——正文吃满整行，按钮落到下方。
形变骨架照 kima 官方 composer 演示（morph.md §11 / kima src/site/morph-demos/composer.vue）：
两态共用同一棵节点树，textarea 不重建；正文两侧让位走实测宽度变量，操作行绝对定位 + translate 承担模式行程，
外壳底部内衬补间给操作行让出高度；正文行数增长瞬时跟随（打字不等），收缩补间。
业务留在宿主：Enter 发送 / Shift+Enter 换行、附件条、加号菜单（上传文件）、发送/停止/继续三态随会话状态切换。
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
const draft = ref('')                 // 尚未发送的正文
const files = ref<{ file: File; url?: string }[]>([])   // 附件及图片预览地址
const menu = ref(false)               // 加号菜单是否打开
const dragging = ref(false)           // 文件是否拖到了输入框上
const picker = ref<HTMLInputElement>()                 // 隐藏的系统文件选择器
let composing = false                 // 输入法选字中：不测量不判定，选完再补一次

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

// 单行高度 = 行高 + 上下内衬，auto 判定「实际折行了没」用它对比 scrollHeight。
function singleLineHeight(element: HTMLTextAreaElement) {
  const style = getComputedStyle(element)
  const px = (value: string) => parseFloat(value) || 0
  return (px(style.lineHeight) || px(style.fontSize) * 1.5) + px(style.paddingTop) + px(style.paddingBottom)
}

/* 自动展开规则（官方同款）：换行 > 1 或实际折行 → 展开；清空 → 收起。
 * 展开后不按新宽度回算行数——否则「展开→变宽→一行→收起→变窄→折行」来回打转。 */
function auto({ expanded }: { expanded: boolean }) {
  const element = textarea.value
  if (!element || composing) return null
  if (expanded) return element.value === '' && !files.value.length ? false : null
  const multiline = element.value.includes('\n')
  const wrapped = element.scrollHeight > singleLineHeight(element) + 1
  return multiline || wrapped || files.value.length ? true : null
}

/* 清空时保留高度补间（正文少掉的行平滑收掉）；打字途中撤掉 ignore，
 * 宽度一变就放弃高度补间，避免「缩到一半被下一次按键打断」。sync watcher 保证与 v-model 同拍。 */
watch(draft, value => {
  const editor = textarea.value?.closest('.composer__editor')
  if (!editor) return
  if (value === '' && !files.value.length) editor.setAttribute('data-morph-reflow', 'ignore')
  else editor.removeAttribute('data-morph-reflow')
}, { flush: 'sync' })

// 内容变化不一定改变尺寸（空行 → 字符），主动补一次测量让 auto 立刻判定。
function measure() {
  if (composing) return
  morph.value?.measure()
}
function handleInput(event: Event) {
  if ((event as InputEvent).isComposing) return
  measure()
}
function compositionStart() { composing = true }
function compositionEnd() {
  composing = false
  nextTick(measure)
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

// --- 发送、停止与继续 ---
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
  if (event.isComposing || event.shiftKey) return // 输入法选字或 Shift+Enter 换行，不发送
  event.preventDefault()
  if (action.value !== 'stop') submit()           // Enter 只管发送和继续；停止留给鼠标点，防误触
}
</script>

<template>
  <KimaMorph ref="morph" :auto="auto" label="消息输入" @click="textarea?.focus()">
    <div class="composer" :class="{ 'is-dragging': dragging }"
      @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
      <div class="composer__field" data-morph-part="field">
        <!-- 附件条：显隐通道成员，有附件才在排版里。 -->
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
        <!-- 正文：高度通道宿主，增长瞬时、收缩补间；收起时两侧给按钮让位。 -->
        <div class="composer__editor" data-morph-height data-morph-grow="instant">
          <div class="composer__editor-inner" data-morph-part="editor" data-morph-anchor data-morph-height-source>
            <textarea
              ref="textarea" v-model="draft" class="composer__input" rows="1"
              placeholder="有什么想做的？" aria-label="输入消息"
              @input="handleInput" @keydown.enter="enter" @paste="paste"
              @compositionstart="compositionStart" @compositionend="compositionEnd"
            ></textarea>
          </div>
        </div>

        <!-- 操作行：绝对定位，收起时 translate 压在正文首行，展开时归零落到正文下方。 -->
        <div class="composer__actions" data-morph-part="row">
          <div class="composer__leading" data-morph-part="leading">
            <KimaMenu
              v-model:open="menu" :items="menuItems"
              icon-only label="更多" placement="top-start" @select="onMenu"
            >
              <template #trigger><Icon :icon="Add01Icon" :size="20" /></template>
            </KimaMenu>
          </div>
          <div class="composer__ending" data-morph-part="actions">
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
          </div>
        </div>
      </div>
      <input
        ref="picker" type="file" multiple hidden
        @change="add(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''"
      />
    </div>
  </KimaMorph>
</template>

<style scoped>
/* 两态布局照 kima 官方 composer 演示：全部尺寸来自 morph 实测变量，不写死两态宽高。 */
.composer {
  --composer-gap: 8px;
  --composer-row: 40px;
  --kima-morph-spring: var(--kima-spring-spatial-m3-close);

  padding: 9px 12px;
  border-radius: 29px;
  background: var(--soft);
}

.composer:focus-within { background: var(--soft-strong); }
.composer.is-dragging { background: color-mix(in srgb, var(--accent) 16%, transparent); }

/* 展开时底部内衬补间，给操作行让出高度（操作行的实测高度写在 --kima-morph-row-height）。 */
.composer[data-morph-ready] {
  transition: padding-block-end var(--kima-morph-spring);
}

[data-morph-expanded='true'] .composer {
  padding-block-end: calc(9px + var(--kima-morph-row-height, 0px) + var(--composer-gap));
}

.composer__field {
  position: relative;
  min-width: 0;
}

/* 附件条：出现在正文上方，flex 换行。 */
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
  border-radius: 14px;
  overflow: hidden;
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

/* 正文左右让位 = 操作区实测宽度 + gap；展开态归零，正文吃满整行。
 * margin 的逐帧插值就是正文宽度的逐帧变化。 */
.composer__editor {
  min-width: 0;
  margin-inline-start: calc(var(--kima-morph-leading-width, 0px) + var(--composer-gap));
  margin-inline-end: calc(var(--kima-morph-actions-width, 0px) + var(--composer-gap));
}

.composer[data-morph-ready] .composer__editor {
  transition:
    margin-inline-start var(--kima-morph-spring),
    margin-inline-end var(--kima-morph-spring);
}

[data-morph-expanded='true'] .composer__editor {
  margin-inline-start: 0;
  margin-inline-end: 0;
}

.composer__editor-inner { min-width: 0; }

/* 原生 textarea：rows=1，field-sizing 自己长高；内衬把首行撑到控件行的中线。 */
.composer__input {
  display: block;
  width: 100%;
  min-width: 0;
  max-height: calc(var(--composer-row) * 4.4);
  margin: 0;
  padding-block: calc((var(--composer-row) - 24px) / 2);
  padding-inline: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 15px;
  line-height: 24px;
  field-sizing: content;
  resize: none;
  overflow-y: auto;
}

.composer__input::placeholder { color: var(--faint); }

/* 操作行：顶边永远从 field 底边起算，只让 translate 承担模式行程——
 * 收起 = 负向抵消一行控件高，压在正文首行；展开 = 归零，落到正文下方。
 * 正文行数变化与按钮同一帧到位，模式行程与底部内衬共用同一颗弹簧。 */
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

.composer[data-morph-ready] .composer__actions {
  transition: translate var(--kima-morph-spring);
}

[data-morph-expanded='true'] .composer__actions {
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

/* 给 kima 的实心按钮提供强调色变量（它的公开令牌），静止/悬停/按下三态一致。 */
.composer__send:is(.is-send, .is-continue) {
  --kima-color-primary: var(--accent);
  --kima-color-on-primary: var(--on-accent);
  --kima-color-primary-hover: var(--accent-hover);
  --kima-color-primary-active: var(--accent);
}

.composer__send {
  width: 32px;
  height: 32px;
  padding: 0;
}
</style>
