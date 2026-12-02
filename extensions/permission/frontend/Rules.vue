<!--
权限规则（设置页「权限」分类）：一行一个工具，右边是「允许 / 询问 / 拒绝」分段选择；第一行「其他工具」就是 * 默认动作。
按参数细分的规则（对话里点「总是允许」记下的）显示条数，分段选择改的是它的兜底动作，细则保留。
底部可以加一个工具名（kima 文本框 + 提交按钮）；除默认行外每行都能删（kima 圆形图标钮）。
整份通过 permission.set 写回 config.permission。
-->
<script setup>
import { computed, defineComponent, h, onMounted, ref } from 'vue'
import { Delete02Icon, PlusSignIcon, Shield01Icon } from '@hugeicons/core-free-icons'
import { kima } from './kima.js'

const props = defineProps({ api: { type: Object, required: true }, ui: { type: Object, required: true } })
const ui = props.ui
const Icon = ui.Icon

// 圆形图标钮：kima 按钮的 icon-only 形态。
const Round = defineComponent({
    props: { label: String },
    setup: (props, { slots }) => () => h(kima('KimaButton'), { variant: 'standard', iconOnly: true, label: props.label }, () => slots.default?.()),
})

// 添加工具名的输入框：kima 文本框，每个按键即时同步（提交按钮的禁用态跟着变）。
const Field = defineComponent({
    props: { modelValue: String, placeholder: String, label: String },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h(kima('KimaTextField'), {
        modelValue: props.modelValue,
        placeholder: props.placeholder,
        label: props.label,
        spellcheck: false,
        'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
    }),
})

// 提交按钮：kima 按钮 + 前置图标。
const Add = defineComponent({
    props: { disabled: Boolean },
    setup: (props) => () => h(kima('KimaButton'), { type: 'submit', variant: 'tonal', disabled: props.disabled }, {
        leading: () => [h(Icon, { icon: PlusSignIcon, size: 16 })],
        default: () => '添加',
    }),
})

/** @type {import('vue').Ref<Record<string, unknown>>} */
const rules = ref({})
const name = ref('')
const options = [{ value: 'allow', label: '允许' }, { value: 'ask', label: '询问' }, { value: 'deny', label: '拒绝' }]

const rows = computed(() => Object.keys(rules.value).filter(key => key !== '*').sort())
/** @param {unknown} value @returns {'allow' | 'ask' | 'deny'} */
const action = value => {
    const all = typeof value === 'object' && value ? (/** @type {Record<string, unknown>} */ (value))['*'] : value
    return all === 'allow' || all === 'deny' ? all : 'ask'
}
/** @param {unknown} value */
const detail = value => {
    if (!value || typeof value !== 'object') return ''
    const count = Object.keys(value).filter(key => key !== '*').length
    return count ? `另有 ${count} 条按参数的允许规则` : ''
}

async function load() { rules.value = await props.api.op('permission.rules') }
/** @param {Record<string, unknown>} next */
async function write(next) { rules.value = next; await props.api.op('permission.set', { permission: next }) }

/** @param {string} key @param {'allow' | 'ask' | 'deny'} value */
function choose(key, value) {
    const current = rules.value[key]
    write({ ...rules.value, [key]: current && typeof current === 'object' ? { ...current, '*': value } : value })
}
/** @param {string} key */
function drop(key) {
    const next = { ...rules.value }
    delete next[key]
    write(next)
}
function add() {
    const key = name.value.trim()
    if (!key || key in rules.value) return
    name.value = ''
    write({ ...rules.value, [key]: 'ask' })
}

onMounted(load)
</script>

<template>
  <p class="ui-hint">工具调用前按这里的规则决定：允许直接执行，询问会在对话里弹出确认条，拒绝直接告诉模型不行。</p>
  <ui.List title="默认">
    <ui.Row :icon="Shield01Icon" tone="warn" title="其他工具" description="没有单独规则的工具都按这个处理">
      <ui.Segmented :model-value="action(rules['*'])" :options="options" label="其他工具" @update:model-value="choose('*', $event)" />
    </ui.Row>
  </ui.List>
  <ui.List title="按工具">
    <ui.Row v-for="key in rows" :key="key" :title="key" :description="detail(rules[key])">
      <ui.Segmented :model-value="action(rules[key])" :options="options" :label="key" @update:model-value="choose(key, $event)" />
      <Round :label="`删除 ${key} 的规则`" title="删除规则" @click="drop(key)"><Icon :icon="Delete02Icon" :size="17" /></Round>
    </ui.Row>
    <!-- 添加规则的行也是 kima 行壳：只借 padding 和行高，输入组自己排。 -->
    <form class="ui-row rules__add" @submit.prevent="add">
      <Field v-model="name" placeholder="工具名，例如 shell" label="工具名" />
      <Add :disabled="!name.trim()" />
    </form>
  </ui.List>
</template>

<style scoped>
/* 添加行是原生 form，不是 kima 组件，借不到行壳的 padding——用 kima 的空间变量补齐（与列表行一致）。 */
.rules__add { display: flex; align-items: center; padding: var(--kima-space-1) var(--kima-space-2); }
.rules__add :deep(.kima-text-field) { flex: 1; min-width: 220px; width: auto; }
</style>
