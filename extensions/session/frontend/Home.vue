<!--
会话主页：标题旁是「新会话」主按钮（kima 实心钮），标题下是 kima 搜索字段（点开形变出输入框，收起即清空过滤），
再按分组列出会话：每行是 kima 列表项。点一行打开标签，行尾可改名、删除。
改名时整行换成标题和分组输入框，回车或离开表单保存。
-->
<script setup>
import { computed, defineComponent, h, nextTick, onMounted, ref, resolveDynamicComponent, watch } from 'vue'
import { Delete02Icon, PencilEdit02Icon, PlusSignIcon } from '@hugeicons/core-free-icons'

const props = defineProps({ app: { type: Object, required: true } })
const Icon = props.app.shared.Components.Icon

// kima 组件登记在宿主 app 上，按名字取（同 settings/frontend/ui.js 的套路）。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 主按钮（新会话）：kima 实心按钮 + 前置图标。
const Primary = defineComponent({
    setup: (_, { slots }) => () => h(kima('KimaButton'), null, {
        leading: () => slots.lead?.(),
        default: () => slots.default?.(),
    }),
})

// 圆形图标钮：kima 按钮的 icon-only 形态。
const Round = defineComponent({
    props: { label: String },
    setup: (props, { slots }) => () => h(kima('KimaButton'), { variant: 'standard', iconOnly: true, label: props.label }, () => slots.default?.()),
})

// 搜索字段：kima 的 morph 搜索框，开合由这里控制；输入即时过滤。
// 展开目标宽 kima 官方只收裸 px（width 文档注明包 min() 会破坏宽度过渡的插值配对），
// 取 280 而不是默认 320：列内宽在 640px 以下是视口减 24px，280 保证 320px 的窄视口也不横向溢出。
const Search = defineComponent({
    props: { modelValue: String, open: Boolean, width: { type: [String, Number], default: '320px' }, placeholder: String, label: String },
    emits: ['update:modelValue', 'update:open'],
    setup: (props, { emit }) => () => h(kima('KimaMorphField'), {
        modelValue: props.modelValue,
        open: props.open,
        width: props.width,
        placeholder: props.placeholder,
        label: props.label,
        'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
        'onUpdate:open': /** @param {boolean} value */ value => emit('update:open', value),
    }),
})

// 行内编辑框：kima 文本框，回车提交。
const Field = defineComponent({
    props: { modelValue: String, placeholder: String, label: String },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h(kima('KimaTextField'), {
        modelValue: props.modelValue,
        placeholder: props.placeholder,
        label: props.label,
        'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
    }),
})

/** @typedef {{ id: string, title: string, group?: string, updatedAt?: number }} SessionEntry */
/** @type {import('vue').Ref<Array<SessionEntry>>} */
const items = ref([])
const query = ref('')
const searching = ref(false)
const editing = ref('')
const draft = ref('')
const groupDraft = ref('')
/** @type {import('vue').Ref<HTMLFormElement[]>} */
const editor = ref([])

/** @type {import('vue').ComputedRef<Array<[string, Array<SessionEntry>]>>} */
const groups = computed(() => {
    const map = new Map()
    for (const item of items.value) map.set(item.group || '最近', [...(map.get(item.group || '最近') ?? []), item])
    return [...map.entries()]
})

// 相对时间：今天内说「几分钟前 / 几小时前」，更早的写日期。
/** @param {number} time @returns {string} */
function when(time) {
    if (!time) return ''
    const minutes = Math.floor((Date.now() - time) / 60000)
    if (minutes < 1) return '刚刚'
    if (minutes < 60) return `${minutes} 分钟前`
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} 小时前`
    if (minutes < 48 * 60) return '昨天'
    const date = new Date(time)
    return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

async function load() { items.value = await props.app.api.op('session.list', { query: query.value }) }
/** @param {string} value */
function search(value) { query.value = value; load() }
// 搜索框收起就退出过滤，列表回到全量。
watch(searching, open => { if (!open && query.value) { query.value = ''; load() } })
async function create() {
    const item = await props.app.api.op('session.create')
    props.app.shell.tabs.open(item.id, item.title)
}
/** @param {SessionEntry} item */
function open(item) { props.app.shell.tabs.open(item.id, item.title) }
/** @param {SessionEntry} item */
async function start(item) {
    editing.value = item.id
    draft.value = item.title
    groupDraft.value = item.group || ''
    await nextTick()
    editor.value[0]?.querySelector('input')?.select()
}
/** @param {SessionEntry} item */
async function save(item) {
    if (editing.value !== item.id) return
    const title = draft.value.trim()
    const group = groupDraft.value.trim()
    editing.value = ''
    if (title && title !== item.title) await props.app.shell.tabs.rename(item.id, title)
    if (group !== (item.group || '')) await props.app.api.op('session.group', { id: item.id, group })
    await load()
}
/** @param {KeyboardEvent} event @param {SessionEntry} item */
function editKey(event, item) {
    if (event.isComposing) return // 中文输入法的回车用于选字，不能提前保存。
    if (event.key === 'Enter') {
        event.preventDefault()
        void save(item)
    }
    if (event.key === 'Escape') editing.value = ''
}
/** @param {SessionEntry} item */
async function remove(item) {
    if (!confirm(`删除「${item.title}」？`)) return
    if (props.app.shell?.state.tabs.some(/** @param {{ id: string }} tab */ tab => tab.id === item.id)) props.app.shell.tabs.close(item.id)
    await props.app.api.op('session.delete', { id: item.id })
    await load()
}

onMounted(load)
props.app.on('session.rename', () => load())
</script>

<template>
  <div class="home">
    <div class="home__column">
      <header class="home__head">
        <h1>会话</h1>
        <Primary @click="create"><template #lead><Icon :icon="PlusSignIcon" :size="18" /></template>新会话</Primary>
      </header>
      <Search
        class="home__search" :model-value="query" :open="searching" :width="280" placeholder="搜索会话" label="搜索会话"
        @update:model-value="search" @update:open="searching = $event"
      />
      <section v-for="[group, list] in groups" :key="group" class="home__group">
        <h2>{{ group }}</h2>
        <template v-for="item in list" :key="item.id">
          <!-- 编辑时把整行还给表单，窄屏也不用和时间、操作按钮争宽度。 -->
          <form v-if="editing === item.id" ref="editor" class="home__edit" @submit.prevent="save(item)"
            @keydown="editKey($event, item)"
            @focusout="$event.relatedTarget?.closest?.('.home__edit') || save(item)">
            <Field v-model="draft" placeholder="标题" label="标题" />
            <Field v-model="groupDraft" placeholder="分组（可留空）" label="分组" />
          </form>
           <div v-else class="home__row">
             <button type="button" class="home__open" @click="open(item)">
               <span class="home__title" :title="item.title">{{ item.title }}</span>
               <span class="home__time">{{ when(item.updatedAt) }}</span>
             </button>
             <Round label="改名" title="改名和分组" @click="start(item)"><Icon :icon="PencilEdit02Icon" :size="17" /></Round>
             <Round label="删除" title="删除" @click="remove(item)"><Icon :icon="Delete02Icon" :size="17" /></Round>
           </div>
        </template>
      </section>
      <p v-if="!items.length" class="home__empty">{{ query ? '没有找到会话' : '还没有会话，点「新会话」开始。' }}</p>
    </div>
  </div>
</template>

<style scoped>
.home { height: 100%; overflow-y: auto; }
.home__column { width: 100%; max-width: 760px; margin: 0 auto; padding: 32px 20px 80px; }
.home__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
.home__head h1 { margin: 0; font-size: 28px; font-weight: 450; letter-spacing: -.01em; }
.home__search { margin-bottom: 28px; }
.home__group + .home__group { margin-top: 20px; }
.home__group h2 { margin: 0 0 6px; padding: 0 12px; font-size: 13px; font-weight: 500; color: var(--faint); }
.home__row { display: flex; align-items: center; gap: 8px; padding-right: 8px; }
/* 打开、改名、删除各有自己的按压范围，标题起点对齐分组名。 */
.home__open { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex: 1; min-width: 0; min-height: 56px; padding: 0 8px 0 12px; border: 0; border-radius: var(--kima-radius-md); background: transparent; color: var(--text); font: inherit; text-align: start; cursor: pointer; }
.home__open:hover { background: var(--hover); }
.home__open:active { background: var(--soft-strong); }
.home__open:focus-visible { outline: var(--kima-focus-ring-width) solid var(--kima-color-focus-ring); outline-offset: var(--kima-focus-ring-offset); }
.home__title { font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.home__time { flex: none; font-size: 13px; color: var(--faint); }
.home__edit { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 8px; padding: 4px 8px; }
.home__empty { margin-top: 48px; text-align: center; color: var(--faint); }
@media (max-width: 640px) {
  .home__column { padding: 20px 12px 64px; }
  .home__head h1 { font-size: 24px; }
  .home__edit { grid-template-columns: minmax(0, 1fr); }
}
</style>
