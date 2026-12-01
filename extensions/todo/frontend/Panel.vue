<!--
任务清单面板（对话顶栏的清单图标打开）：上面一行进度「已完成 n / 共 m」和 kima 细进度条，下面每条任务一个 kima 列表项，
行首是 kima 复选框（面板只读，用禁用态呈现状态；完成是对勾并变淡划线）。
清单由模型通过 todo 工具维护，这里只读，随 todo.update 推送实时刷新，切换会话时重读。
-->
<script setup>
import { computed, defineComponent, h, onMounted, ref, resolveDynamicComponent, watch } from 'vue'
import { CheckListIcon } from '@hugeicons/core-free-icons'

const props = defineProps({ app: { type: Object, required: true } })
const Icon = props.app.shared.Components.Icon

// kima 组件登记在宿主 app 上，按名字取（同 settings/frontend/ui.js 的套路）。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 细进度条：kima 线形进度。
const Progress = defineComponent({
    props: { value: { type: Number, default: 0 }, max: { type: Number, default: 100 } },
    setup: (props) => () => h(kima('KimaProgress'), { value: props.value, max: props.max, label: '任务进度' }),
})

// 一条任务：kima 列表项 + 行首只读复选框；清单由模型维护，这里不响应点击。
const Item = defineComponent({
    props: { done: Boolean },
    setup: (props, { slots }) => () => h(kima('KimaListItem'), { class: ['todo__item', { 'is-done': props.done }] }, {
        leading: () => [h(kima('KimaCheckbox'), { modelValue: props.done, disabled: true })],
        default: () => slots.default?.(),
    }),
})

/** @typedef {{ id: string, content: string, status: 'done' | 'pending' }} TodoItem */
/** @type {import('vue').Ref<Array<TodoItem>>} */
const items = ref([])

async function load() {
    const id = props.app.api.id()
    if (!id) { items.value = []; return }
    const result = await props.app.api.op('todo.list', { id })
    items.value = result.items ?? []
}

const done = computed(() => items.value.filter(item => item.status === 'done').length)

props.app.on('todo.update', /** @param {{ items?: TodoItem[] }} data */ data => { items.value = data.items ?? [] })
watch(() => props.app.api.id(), load)
onMounted(load)
</script>

<template>
  <div class="todo">
    <template v-if="items.length">
      <div class="todo__progress">
        <span>已完成 {{ done }} / 共 {{ items.length }}</span>
        <Progress :value="done" :max="items.length" />
      </div>
      <div class="todo__list" role="list">
        <Item v-for="item in items" :key="item.id" :done="item.status === 'done'">
          <span class="todo__content">{{ item.content }}</span>
        </Item>
      </div>
    </template>
    <div v-else class="todo__empty">
      <Icon :icon="CheckListIcon" :size="28" />
      <strong>还没有任务</strong>
      <p>模型做多步工作时会在这里列出计划和进度。</p>
    </div>
  </div>
</template>

<style scoped>
.todo__progress { display: grid; gap: 8px; margin-bottom: 14px; font-size: 13px; color: var(--muted); }
.todo__list { display: grid; gap: 2px; }
/* 清单只读：列表项收掉手型（原版不可点），悬停底保留引导视线。 */
.todo__item { cursor: default; }
.todo__item.is-done .todo__content { color: var(--faint); text-decoration: line-through; }
/* 完成的对勾走成功色（对齐原版）：勾选图标的颜色挂在 kima 复选框的 __box 上（吃 currentColor），写在外层 label 上不生效。 */
.todo__item.is-done :deep(.kima-checkbox__box) { color: var(--success); }
.todo__content { font-size: 14px; line-height: 20px; overflow-wrap: anywhere; }
.todo__empty { display: grid; justify-items: center; gap: 8px; padding: 48px 12px; text-align: center; color: var(--faint); }
.todo__empty strong { color: var(--text); font-size: 15px; font-weight: 500; }
.todo__empty p { margin: 0; font-size: 13px; }
</style>
