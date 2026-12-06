<!--
最顶上一栏：左边是入口图标（会话主页），中间是已打开的会话标签（像浏览器），标签后面是 +，右边是设置。
入口和 + 都由别的扩展用 shell.bar.add 登记，画成 kima 的圆形图标钮（tonal 表示当前页/软底），无 icon 时显示文字。
标签是软胶囊：点选、双击改名、× 从条上拿掉（会话本身还在列表里）。标签多了就横向滚动，+ 和两侧入口始终露在外面。
改名框是胶囊里的原生小输入框：kima 文本框只有 57px 一档高度（--kima-field-height 无尺寸变体），56px 的顶栏连原高都放不下，
而浏览器式标签胶囊条是 kima 无对应物的保留结构，改名框跟着胶囊走原生。
设置页打开时整条栏不渲染（见 Chrome.vue）：设置是覆盖整页的一层，返回由设置页自己的返回钮负责，顶栏不再叠一个入口。
-->
<script setup>
import { nextTick, ref, watch } from 'vue'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { state } from './state.js'
import { Round } from './kima.js'

const props = defineProps({ shell: { type: Object, required: true }, app: { type: Object, required: true } })
const Icon = props.app.shared.Components.Icon
const editing = ref('')
const draft = ref('')
/** @type {import('vue').Ref<Array<HTMLInputElement> | null>} */
const input = ref(null)
/** @type {import('vue').Ref<HTMLElement | null>} */
const tabs = ref(null)

// 从列表打开标签或把窗口拉窄时，都把当前标签留在可视区。
function showCurrent() {
    tabs.value?.querySelector('.is-on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
watch(() => [state.page, state.session], showCurrent, { flush: 'post' })
watch(tabs, (list, _, onCleanup) => {
    if (!list) return
    const observer = new ResizeObserver(showCurrent)
    observer.observe(list)
    onCleanup(() => observer.disconnect())
})

/** @param {string} id */
function close(id) { props.shell.tabs.close(id) }
/** @param {{ id: string, title: string }} item */
async function start(item) {
    editing.value = item.id
    draft.value = item.title
    await nextTick()
    input.value?.[0]?.select()
}
/** @param {{ id: string, title: string }} item */
function commit(item) {
    const title = draft.value.trim()
    editing.value = ''
    if (title && title !== item.title) props.shell.tabs.rename(item.id, title)
}
/** @param {{ id: string }} item */
const on = item => (item.id === 'home' && state.page === 'home') || (item.id === state.page)
</script>

<template>
  <nav class="bar" aria-label="已打开的会话">
    <Round
      v-for="item in state.start" :key="item.id" :on="on(item)" :label="item.title || item.label"
      :title="item.title || item.label" @click="item.run?.()"
    ><Icon v-if="item.icon" :icon="item.icon" :size="18" /><span v-else>{{ item.label }}</span></Round>

    <div v-if="state.tabs.length" ref="tabs" class="bar__tabs" role="tablist">
      <div
        v-for="item in state.tabs" :key="item.id" class="bar__tab" role="tab"
        :class="{ 'is-on': state.page === 'session' && state.session === item.id }"
        :aria-selected="state.page === 'session' && state.session === item.id"
        :title="item.title" @click="shell.tabs.open(item.id)" @dblclick="start(item)"
      >
        <input v-if="editing === item.id" ref="input" v-model="draft" class="bar__rename" aria-label="标签标题"
          @blur="commit(item)" @keydown.enter="commit(item)" @keydown.esc="editing = ''" @click.stop>
        <span v-else class="bar__title">{{ item.title }}</span>
        <Round class="bar__close" label="关闭标签" title="关闭标签" @click.stop="close(item.id)">
          <Icon :icon="Cancel01Icon" :size="14" />
        </Round>
      </div>
    </div>
    <Round
      v-for="item in state.extras" :key="item.id" soft :label="item.title || item.label"
      :title="item.title || item.label" @click="item.run?.()"
    ><Icon v-if="item.icon" :icon="item.icon" :size="20" /><span v-else>{{ item.label }}</span></Round>
    <div v-if="state.end.length" class="bar__end">
      <Round
        v-for="item in state.end" :key="item.id" :on="on(item)" :label="item.title || item.label"
        :title="item.title || item.label" @click="item.run?.()"
      ><Icon v-if="item.icon" :icon="item.icon" :size="18" /><span v-else>{{ item.label }}</span></Round>
    </div>
  </nav>
</template>

<style scoped>
.bar { --bar-gap: 8px; display: flex; align-items: center; gap: var(--bar-gap); min-height: 56px; padding-inline: 12px; background: var(--bg); }
.bar > :not(.bar__tabs) { flex: none; }
.bar__end { display: flex; gap: var(--bar-gap); margin-inline-start: auto; }
.bar__tabs {
  display: flex; align-items: center; gap: 4px; min-width: 0; padding-block: 4px;
  overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain;
}
.bar__tabs::-webkit-scrollbar { display: none; }
.bar__tab {
  display: flex; align-items: center; gap: 4px; flex: none; max-width: 200px;
  padding: var(--kima-space-1) var(--kima-space-1) var(--kima-space-1) 14px;
  border-radius: 999px; color: var(--muted); font-size: 13.5px; cursor: pointer; user-select: none;
}
.bar__tab:hover:not(:has(.bar__close:hover, .bar__rename:hover)) { background: var(--hover); color: var(--text); }
.bar__tab.is-on { background: var(--soft-strong); color: var(--text); font-weight: 550; }
.bar__tab:active:not(:has(.bar__close:active, .bar__rename:active)) { background: var(--kima-color-wash-selected); color: var(--text); }
.bar__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar__rename { width: 128px; min-width: 0; height: 26px; padding: 0 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--text); font: inherit; }
/* 标签内的关闭钮用紧凑尺寸，标签的内边距给悬停圆留出等距的边。 */
.bar__close { flex: none; --kima-button-height-s: var(--kima-control-height-lg); }
@media (max-width: 640px) {
  .bar { --bar-gap: 4px; min-height: 52px; padding-inline: 8px; }
  .bar__tab { max-width: 148px; padding-left: 12px; }
}
</style>
