<!--
会话主页：分组、搜索和列表共享一块工作区。窄屏时分组移到列表上方。
由 shell 在 #/ 挂载：<Home :app="app" />。点会话打开标签；改名时整行换成表单。
-->
<script setup>
import { computed, defineComponent, h, nextTick, onMounted, ref, resolveDynamicComponent } from 'vue'
import { BubbleChatIcon, Delete02Icon, PencilEdit02Icon, PlusSignIcon } from '@hugeicons/core-free-icons'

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

// 搜索和行内编辑共用 Kima 文本框；搜索内容输入即生效。
const Field = defineComponent({
    props: { modelValue: String, placeholder: String, label: String, type: String },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h(kima('KimaTextField'), {
        modelValue: props.modelValue,
        placeholder: props.placeholder,
        label: props.label,
        type: props.type,
        'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
    }),
})

/** @typedef {{ id: string, title: string, group?: string, updatedAt?: number }} SessionEntry */
/** @type {import('vue').Ref<Array<SessionEntry>>} */
const items = ref([])
const query = ref('')
/** @type {import('vue').Ref<string | null>} */
const selectedGroup = ref(null) // null 是全部，空字符串是未分组。
const loaded = ref(false)
const error = ref('')
const editing = ref('')
const draft = ref('')
const groupDraft = ref('')
/** @type {import('vue').Ref<HTMLFormElement[]>} */
const editor = ref([])

const groups = computed(() => {
    const names = new Set(items.value.map(item => item.group || ''))
    return [...names].sort((left, right) => left.localeCompare(right, 'zh-CN'))
})

// 从同一份列表筛选与分段，输入搜索词时不用反复请求后端。
const sections = computed(() => {
    const needle = query.value.trim().toLowerCase()
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)
    /** @type {Map<string, SessionEntry[]>} */
    const dates = new Map()
    for (const item of items.value) {
        if (selectedGroup.value !== null && selectedGroup.value !== (item.group || '')) continue
        if (!item.title.toLowerCase().includes(needle) && !item.id.toLowerCase().includes(needle)) continue
        const time = item.updatedAt ?? 0
        const label = time >= today.getTime() ? '今天' : time >= yesterday.getTime() ? '昨天' : '更早'
        if (!dates.has(label)) dates.set(label, [])
        dates.get(label)?.push(item)
    }
    return [...dates]
})

// 相对时间：今天内说「几分钟前 / 几小时前」，更早的写日期。
/** @param {number} [time] @returns {string} */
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

async function load() {
    error.value = ''
    try { items.value = await props.app.api.op('session.list') }
    catch { error.value = '读取会话失败，请刷新页面重试。' }
    finally { loaded.value = true }
}
async function create() {
    const item = await props.app.api.op('session.create', { group: selectedGroup.value ?? '' })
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
/** @param {FocusEvent} event @param {SessionEntry} item */
function leftEdit(event, item) {
    const next = event.relatedTarget
    if (next instanceof Element && next.closest('.home__edit')) return // 焦点还在表单里，继续编辑
    void save(item)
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
  <main class="home">
    <div class="home__workspace">
    <aside class="home__sidebar">
      <h2 class="home__sidebar-title">分组</h2>
      <nav class="home__groups" aria-label="会话分组">
        <button type="button" :aria-pressed="selectedGroup === null" @click="selectedGroup = null">全部会话</button>
        <button v-for="group in groups" :key="group" type="button" :title="group || '未分组'"
          :aria-pressed="selectedGroup === group" @click="selectedGroup = group">{{ group || '未分组' }}</button>
      </nav>
    </aside>

    <div class="home__column">
      <header class="home__head">
        <div class="home__heading">
          <h1>{{ selectedGroup === null ? '会话' : selectedGroup || '未分组' }}</h1>
          <Primary @click="create"><template #lead><Icon :icon="PlusSignIcon" :size="18" /></template>新会话</Primary>
        </div>
        <Field v-model="query" type="search" placeholder="搜索会话" label="搜索会话" />
      </header>
      <div class="home__sessions">
      <p v-if="error" class="home__empty" role="alert">{{ error }}</p>
      <p v-else-if="!loaded" class="home__empty" role="status">正在读取会话…</p>
      <section v-for="[date, list] in sections" :key="date" class="home__group">
        <h2>{{ date }}</h2>
        <template v-for="item in list" :key="item.id">
          <!-- 编辑时把整行还给表单，窄屏也不用和时间、操作按钮争宽度。焦点仍在表单内（如两个输入框互切）时不保存。 -->
          <form v-if="editing === item.id" ref="editor" class="home__edit" @submit.prevent="save(item)"
            @keydown="editKey($event, item)"
            @focusout="leftEdit($event, item)">
            <Field v-model="draft" placeholder="标题" label="标题" />
            <Field v-model="groupDraft" placeholder="分组（可留空）" label="分组" />
          </form>
          <div v-else class="home__row">
            <button type="button" class="home__open" @click="open(item)">
              <Icon :icon="BubbleChatIcon" :size="16" />
              <span class="home__copy">
                <span class="home__title" :title="item.title">{{ item.title }}</span>
                <span v-if="selectedGroup === null && item.group" class="home__meta" :title="item.group">{{ item.group }}</span>
              </span>
              <span class="home__meta home__time">{{ when(item.updatedAt) }}</span>
            </button>
            <Round label="改名" title="改名和分组" @click="start(item)"><Icon :icon="PencilEdit02Icon" :size="17" /></Round>
            <Round label="删除" title="删除" @click="remove(item)"><Icon :icon="Delete02Icon" :size="17" /></Round>
          </div>
        </template>
      </section>
      <p v-if="loaded && !error && !sections.length" class="home__empty">{{ query.trim() ? '没有找到会话' : '这里还没有会话，点「新会话」开始。' }}</p>
      </div>
    </div>
    </div>
  </main>
</template>

<style scoped>
.home {
  height: 100%;
}
/* 外框由壳统一绘制；分组栏和会话列表各自滚动。 */
.home__workspace {
  display: grid;
  grid-template-columns: minmax(0, 14rem) minmax(0, 1fr);
  gap: var(--kima-space-6);
  max-width: 66rem;
  height: 100%;
  margin-inline: auto;
  padding-inline: var(--workspace-padding);
}
.home__sidebar, .home__column { min-width: 0; min-height: 0; }
.home__sidebar { display: flex; flex-direction: column; gap: var(--kima-space-3); overflow-y: auto; padding-block: var(--workspace-padding); padding-inline-end: var(--kima-space-3); }
.home__column { display: flex; flex-direction: column; padding-block-start: var(--workspace-padding); }
.home__sidebar-title, .home__heading { display: flex; align-items: center; min-height: var(--workspace-heading); }
.home__sidebar-title { margin: 0; padding-inline: var(--kima-space-2); font-size: 13px; font-weight: 500; color: var(--muted); }
.home__groups { display: grid; gap: var(--kima-space-1); }
.home__group h2 { margin: 0; padding: var(--kima-space-2); font-size: 13px; font-weight: 500; color: var(--muted); }
.home__groups button {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  padding: var(--kima-space-2); border: 0; border-radius: var(--kima-radius-md);
  background: transparent; color: var(--muted); font: inherit; text-align: start; cursor: pointer;
}
.home__groups button:hover, .home__groups button[aria-pressed="true"] { background: var(--soft); color: var(--text); }
/* 页头在滚动区之外，列表里的按钮和高亮也只能在列表范围内绘制。 */
.home__head { flex: none; display: grid; gap: var(--kima-space-3); padding-bottom: var(--kima-space-3); }
.home__sessions { flex: 1; min-height: 0; overflow-y: auto; padding-block-end: var(--workspace-padding); }
/* 搜索框靠浅底和圆角与列表区分，键盘焦点仍由 Kima 显示。 */
.home__head :deep(.kima-text-field) {
  --kima-field-height: var(--workspace-heading);
  --kima-field-padding: var(--kima-space-4);
  --kima-radius-input: var(--kima-radius-full);
  --kima-color-input-border: transparent;
  --kima-color-input-bg: var(--soft);
}
.home__heading { justify-content: space-between; gap: var(--kima-space-2); }
.home__heading > :last-child { flex: none; }
.home__head h1 { margin: 0; font-size: var(--workspace-title); font-weight: 550; overflow-wrap: anywhere; }
.home__group + .home__group { margin-top: var(--kima-space-4); }
.home__row { display: flex; align-items: center; gap: 8px; padding-right: 8px; }
/* 操作保持可见；鼠标进入行或键盘聚焦时再加深，标题仍是视觉重点。 */
.home__row > button:not(.home__open) { color: var(--faint); }
.home__row:is(:hover, :focus-within) > button:not(.home__open) { color: var(--muted); }
/* 打开、改名、删除各有自己的按压范围，悬停操作按钮时不会点亮整行。 */
.home__open { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: var(--kima-control-height-xl); padding: var(--kima-space-1) var(--kima-space-2); border: 0; border-radius: var(--kima-radius-md); background: transparent; color: var(--text); font: inherit; text-align: start; cursor: pointer; }
.home__open:hover { background: var(--hover); }
.home__open:active { background: var(--soft-strong); }
.home__open:focus-visible { outline: var(--kima-focus-ring-width) solid var(--kima-color-focus-ring); outline-offset: var(--kima-focus-ring-offset); }
.home__copy { display: flex; align-items: baseline; gap: var(--kima-space-2); flex: 1; min-width: 0; }
.home__title, .home__copy .home__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.home__title { font-size: 14px; }
.home__meta { font-size: 12px; color: var(--faint); }
.home__time { flex: none; }
.home__edit { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 8px; padding: 4px 8px; }
.home__empty { margin-top: 48px; text-align: center; color: var(--faint); }
@media (max-width: 700px) {
  .home__workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); gap: 0; }
  .home__sidebar { padding-inline-end: 0; }
  .home__sidebar-title { display: none; }
  .home__groups { display: flex; overflow-x: auto; }
  .home__groups button { flex: none; max-width: 100%; }
  /* 时间移至标题下方，把窄屏的横向空间留给会话名称。 */
  .home__open { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 var(--kima-space-2); }
  .home__open > :first-child { grid-row: span 2; }
  .home__time { grid-column: 2; }
  .home__copy { flex-direction: column; gap: 0; align-items: stretch; }
  .home__edit { grid-template-columns: minmax(0, 1fr); }
}
</style>
