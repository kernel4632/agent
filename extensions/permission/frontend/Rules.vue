<!--
权限规则（设置页「安全」分类）：照旧版 SettingsView 的分组卡片语言重排——分组标题 + 圆角卡片 + 行 + 右侧控件。
「默认」卡片里一行「其他工具」，就是 * 兜底动作；「按工具」卡片一行一个工具，右边是允许 / 询问 / 拒绝。
按参数细分的规则（对话里点「总是允许」记下的）在说明里显示条数；分段选择改的是兜底动作，细则原样保留。
卡片最后一行是添加工具：左边标题说明，右边工具名输入框和按钮。
整份通过 permission.set 写回 config.permission。
调用示例（设置页会自动渲染）：
    <component :is="Rules" :api="app.api" :ui="ui" />
-->
<script setup>
import { computed, defineComponent, h, onMounted, ref, resolveDynamicComponent } from 'vue'
import { Delete02Icon, PlusSignIcon, Shield01Icon, Wrench01Icon } from '@hugeicons/core-free-icons'

const props = defineProps({
    api: { type: Object, required: true },
    ui: { type: Object, required: true },
})
const ui = props.ui
const Icon = ui.Icon

// kima 组件登记在宿主 app 上，按名字取；写在渲染函数里才拿得到宿主上下文。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 添加工具的输入框：每个按键即时同步（kit 的 Field 失焦才提交，会让「添加」一直停在禁用态）。
// 只在这一格用，因为它是唯一要拿输入值控制按钮状态的输入框。
const TypeField = defineComponent({
    props: { modelValue: String, placeholder: String, label: String },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h(kima('KimaTextField'), {
        modelValue: props.modelValue, placeholder: props.placeholder, 'aria-label': props.label, spellcheck: false,
        'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
    }),
})

const options = [{ value: 'allow', label: '允许' }, { value: 'ask', label: '询问' }, { value: 'deny', label: '拒绝' }]
const actions = { allow: '允许直接执行', ask: '执行前先问你', deny: '命中后直接拒绝' }

/** @type {import('vue').Ref<Record<string, unknown> | null>} */
const rules = ref(null)                              // null = 还没读完
const name = ref('')
const error = ref('')

const rows = computed(() => Object.keys(rules.value ?? {}).filter(key => key !== '*').sort())
const tone = { allow: 'success', ask: 'warn', deny: '' }

/** @param {unknown} value @returns {'allow' | 'ask' | 'deny'} */
const action = value => {
    const all = typeof value === 'object' && value ? /** @type {Record<string, unknown>} */ (value)['*'] : value
    return all === 'allow' || all === 'deny' ? all : 'ask'
}
/** @param {unknown} value */
const detail = value => {
    if (!value || typeof value !== 'object') return ''
    const count = Object.keys(value).filter(key => key !== '*').length
    return count ? `保留 ${count} 条按参数的规则` : ''
}
/** @param {unknown} value */
const describe = value => [actions[action(value)], detail(value)].filter(Boolean).join(' · ')

/** @param {unknown} item */
const message = item => item instanceof Error ? item.message : String(item)

async function load() {
    error.value = ''
    try { rules.value = /** @type {Record<string, unknown>} */ (await props.api.op('permission.rules')) }
    catch (item) { error.value = `读取规则失败：${message(item)}` }
}

// 先改界面再落盘：规则页的开关要跟手；写失败时重新读一次，界面回到后端的真实状态。
/** @param {Record<string, unknown>} next */
async function write(next) {
    rules.value = next
    error.value = ''
    try { await props.api.op('permission.set', { permission: next }) }
    catch (item) { error.value = `保存失败：${message(item)}`; await load() }
}

/** @param {string} key @param {'allow' | 'ask' | 'deny'} value */
function choose(key, value) {
    const current = rules.value?.[key]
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
    if (!key || (rules.value && key in rules.value)) return
    name.value = ''
    write({ ...rules.value, [key]: 'ask' })
}

onMounted(load)
</script>

<template>
  <p class="ui-hint">工具调用前按这里的规则决定：允许直接执行，询问会在对话里弹出确认条，拒绝直接告诉模型不行。</p>
  <p v-if="error" class="ui-error" role="alert">{{ error }}</p>

  <ui.List title="默认">
    <ui.Row class="rules__row" :icon="Shield01Icon" tone="warn" title="其他工具" description="没有单独规则的工具都按这个处理">
      <ui.Segmented :model-value="action(rules?.['*'])" :options="options" label="其他工具的默认动作" @update:model-value="choose('*', $event)" />
    </ui.Row>
  </ui.List>

  <ui.List :title="rows.length ? `按工具（${rows.length}）` : '按工具'">
    <ui.Row
      v-for="key in rows" :key="key" class="rules__row" :icon="Wrench01Icon" :tone="tone[action(rules?.[key])]"
      :title="key" :description="describe(rules?.[key])"
    >
      <ui.Segmented :model-value="action(rules?.[key])" :options="options" :label="key" @update:model-value="choose(key, $event)" />
      <ui.Button variant="standard" icon-only :label="`删除 ${key} 的规则`" title="删除规则" @click="drop(key)">
        <Icon :icon="Delete02Icon" :size="17" />
      </ui.Button>
    </ui.Row>

    <!-- 添加工具：行结构和其他设置行一致；输入框每敲一个字就同步，按钮的可用态跟着变。 -->
    <form class="rules__add" @submit.prevent="add">
      <span class="rules__add-copy">
        <strong>添加工具</strong>
        <small>写对话里工具调用的名字，例如 shell</small>
      </span>
      <span class="rules__add-control">
        <TypeField v-model="name" class="rules__field" placeholder="工具名" label="工具名" />
        <ui.Button type="submit" variant="primary" :disabled="!name.trim()">
          <Icon :icon="PlusSignIcon" :size="16" />添加
        </ui.Button>
      </span>
    </form>
  </ui.List>
</template>

<style scoped>
/* 添加行照 ui.Row 的几何自己搭：左边标题说明、右边输入框和按钮，窄容器里控件换到下一行。 */
.rules__add {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 20px;
  border-top: .5px solid var(--line);
}
.rules__add-copy { display: grid; min-width: 0; flex: 1; gap: 2px; }
.rules__add-copy strong { color: var(--text); font-size: 15px; font-weight: 550; line-height: 22px; }
.rules__add-copy small { color: var(--muted); font-size: 12.5px; line-height: 18px; }
.rules__add-control { display: flex; flex: none; align-items: center; justify-content: flex-end; gap: 8px; max-width: 100%; }
.rules__field { width: 200px; min-width: 0; }

@container set (max-width: 560px) {
  /* 窄屏：分段选择换到标题下面占满整行，否则它会把工具名挤成一列单字（实测 420px 宽时）。 */
  .rules__row { flex-wrap: wrap; }
  .rules__row :deep(.kima-list-item__trailing) { flex-basis: 100%; }
  .rules__row :deep(.ui-row__control) { width: 100%; justify-content: flex-start; }
  .rules__add { flex-wrap: wrap; padding: 12px 16px; }
  .rules__add-control { width: 100%; }
  .rules__field { flex: 1; width: auto; }
}
</style>
