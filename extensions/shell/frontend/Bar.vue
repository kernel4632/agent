<!--
最顶上一栏：左边是入口图标（会话主页），中间是已打开的会话标签（像浏览器），标签后面是 +，右边是设置。
入口和 + 都由别的扩展用 shell.bar.add 登记，画成 kima 的圆形图标钮（tonal 表示当前页/软底），无 icon 时显示文字。
标签是软胶囊：点选、双击改名（kima 文本框）、× 从条上拿掉（会话本身还在列表里）。标签多了就横向滚动，+ 和两侧入口始终露在外面。
-->
<script setup>
import { defineComponent, h, nextTick, ref, resolveDynamicComponent } from 'vue'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { state } from './state.js'

const props = defineProps({ shell: { type: Object, required: true }, app: { type: Object, required: true } })
const Icon = props.app.shared.Components.Icon
const editing = ref('')
const draft = ref('')
/** @type {import('vue').Ref<Array<HTMLElement> | null>} */
const field = ref(null)

// kima 组件登记在宿主 app 上，按名字取（同 settings/frontend/ui.js 的套路）。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 圆形图标钮：kima 按钮的 icon-only 形态；on / soft 时换 tonal 底。
const Round = defineComponent({
    props: { on: Boolean, soft: Boolean, label: String },
    setup: (props, { slots }) => () => h(kima('KimaButton'), {
        variant: props.on || props.soft ? 'tonal' : 'standard',
        iconOnly: true,
        label: props.label,
    }, () => slots.default?.()),
})

// 标签改名框：kima 文本框，失焦或回车提交、Esc 放弃（监听器由文本框转发给内部 input）。
const Rename = defineComponent({
    props: { modelValue: String, label: String },
    emits: ['update:modelValue', 'commit', 'cancel'],
    setup: (props, { emit }) => () => h(kima('KimaTextField'), {
        modelValue: props.modelValue,
        label: props.label,
        'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
        onBlur: () => emit('commit'),
        onKeydown: /** @param {KeyboardEvent} event */ event => {
            if (event.key === 'Enter') emit('commit')
            else if (event.key === 'Escape') emit('cancel')
        },
    }),
})

/** @param {string} id */
function close(id) { props.shell.tabs.close(id) }
/** @param {{ id: string, title: string }} item */
async function start(item) {
    editing.value = item.id
    draft.value = item.title
    await nextTick()
    field.value?.[0]?.querySelector('input')?.select()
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

    <div class="bar__tabs" role="tablist">
      <div
        v-for="item in state.tabs" :key="item.id" class="bar__tab" role="tab"
        :class="{ 'is-on': state.page === 'session' && state.session === item.id }"
        :aria-selected="state.page === 'session' && state.session === item.id"
        :title="item.title" @click="shell.tabs.open(item.id)" @dblclick="start(item)"
      >
        <span v-if="editing === item.id" ref="field" class="bar__rename" @click.stop>
          <Rename v-model="draft" label="标签标题" @commit="commit(item)" @cancel="editing = ''" />
        </span>
        <span v-else class="bar__title">{{ item.title }}</span>
        <Round class="bar__close hit" label="关闭标签" @click.stop="close(item.id)">
          <Icon :icon="Cancel01Icon" :size="14" />
        </Round>
      </div>
    </div>
    <Round
      v-for="item in state.extras" :key="item.id" soft :label="item.title || item.label"
      :title="item.title || item.label" @click="item.run?.()"
    ><Icon v-if="item.icon" :icon="item.icon" :size="18" /><span v-else>{{ item.label }}</span></Round>
    <span class="bar__gap"></span>

    <Round
      v-for="item in state.end" :key="item.id" :on="on(item)" :label="item.title || item.label"
      :title="item.title || item.label" @click="item.run?.()"
    ><Icon v-if="item.icon" :icon="item.icon" :size="18" /><span v-else>{{ item.label }}</span></Round>
  </nav>
</template>

<style scoped>
.bar { display: flex; align-items: center; gap: 8px; height: 56px; padding: 0 12px; background: var(--bg); border-bottom: 1px solid var(--line-soft); }
.bar__tabs {
  display: flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 0; height: 100%; padding: 0 4px;
  overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain;
  mask-image: linear-gradient(to right, transparent, #000 8px, #000 calc(100% - 8px), transparent);
}
.bar__tabs::-webkit-scrollbar { display: none; }
.bar__gap { flex: 1; min-width: 0; }
.bar__tab {
  display: flex; align-items: center; gap: 4px; flex: none; height: 36px; max-width: 200px; padding: 0 6px 0 14px;
  border-radius: 999px; color: var(--muted); font-size: 13.5px; cursor: pointer; user-select: none;
}
.bar__tab:hover { background: var(--hover); color: var(--text); }
.bar__tab.is-on { background: var(--soft-strong); color: var(--text); font-weight: 550; }
.bar__title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* kima 文本框默认 57px 高，标签胶囊里放不下：这一处把内芯压到 28px。 */
.bar__rename { display: block; width: 132px; }
.bar__rename :deep(.kima-text-field__control) { height: 28px; }
/* kima 图标钮默认 40px，同样超出 36px 的标签胶囊：关掉按钮缩到 26px，.hit 把触达区补回来。 */
.bar__close { width: 26px; height: 26px; min-height: 0; padding: 0; }
@media (max-width: 640px) {
  .bar { gap: 4px; padding: 0 8px; height: 52px; }
  .bar__tab { max-width: 148px; padding-left: 12px; }
}
</style>
