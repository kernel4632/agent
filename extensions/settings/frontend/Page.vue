<!--
设置整页，布局照旧前端 SettingsView（RikkaHub）：设置首页是分组的行（图标、标题、一行说明、箭头），点一行进分类页，
分类页里还能再点进详情（某个供应商、某条 MCP 连接），每层顶上都有圆形返回钮和标题。
宽屏（容器 ≥ 880px）左边常驻设置首页、右边是分类或详情；手机上一层一层叠，返回就退一层。
地址：#/settings 首页，#/settings/<分类>，#/settings/<分类>/<详情>。分类来自 shell.pages（parent: 'settings'），
后端登记了表单却没有专门页面的，自动成为「扩展设置」组里的一页，用 Form 渲染。
分类和详情不再是 v-if 一帧换页：KimaMorph 把它们标成显隐通道，进出各补一段高度与淡入过渡。
-->
<script setup>
import { computed, ref, watch } from 'vue'
import { ArrowLeft01Icon, Settings02Icon, SlidersHorizontalIcon } from '@hugeicons/core-free-icons'
import { kit } from './ui.js'
import Form from './Form.vue'

const props = defineProps({ app: { type: Object, required: true }, shell: { type: Object, required: true } })
const ui = kit(props.app.shared.Components.Icon)
const Icon = ui.Icon
/** @type {import('vue').Ref<Array<import('agent-extension').SettingForm>>} */
const forms = ref([])

async function load() { forms.value = await props.app.api.op('settings.forms').catch(() => []) }
load()

/** @type {import('vue').ComputedRef<Array<Record<string, any>>>} */
const sections = computed(() => {
    const pages = props.shell.state.pages.filter(/** @param {import('agent-extension').ShellPage} item */ item => item.parent === 'settings')
    const claimed = new Set(pages.flatMap(/** @param {import('agent-extension').ShellPage} item */ item => [item.id, ...(item.ids ?? [])]))
    const extra = forms.value.filter(/** @param {import('agent-extension').SettingForm} form */ form => !claimed.has(form.id)).map((form, index) => ({
        id: form.id, title: form.title, description: form.description || '由扩展登记的设置项', icon: SlidersHorizontalIcon,
        group: '扩展设置', order: 100 + index, component: Form, ids: [form.id],
    }))
    return [...pages, ...extra].sort((a, b) => (a.order ?? 50) - (b.order ?? 50))
})

const groups = computed(() => {
    const map = new Map()
    for (const item of sections.value) map.set(item.group || '其他', [...(map.get(item.group || '其他') ?? []), item])
    return [...map.entries()]
})

const route = computed(() => {
    const [id = '', ...rest] = (props.shell.category || '').split('/')
    return { id, detail: rest.length ? decodeURIComponent(rest.join('/')) : '' }
})
const current = computed(() => sections.value.find(/** @param {Record<string, any>} item */ item => item.id === route.value.id) ?? null)
// 空白占位只在还没选中分类时显示；选中后交给 Morph 过渡。
const paneOpen = computed(() => Boolean(current.value))
// 手机上双栏叠同一格：首页与分类页谁在上面由它决定。
const atHome = computed(() => !current.value)

const nav = computed(() => ({
    open: /** @param {string} detail */ detail => props.shell.go(`#/settings/${route.value.id}/${encodeURIComponent(detail)}`),
    back: () => up(),
}))

/** @param {Record<string, any>} item */
function open(item) { props.shell.go(`#/settings/${item.id}`) }
function up() { props.shell.go(route.value.detail ? `#/settings/${route.value.id}` : '#/settings') }
function leave() { props.shell.go(props.shell.state.back || '#/') }

// 换分类时把右侧滚回顶部，避免停在上一页的位置。
/** @type {import('vue').Ref<HTMLElement | null>} */
const scroller = ref(null)
watch(() => props.shell.category, () => scroller.value?.scrollTo?.(0, 0))
</script>

<template>
  <div class="set">
    <div class="set__grid" :class="{ 'has-pane': current, 'has-detail': route.detail, 'has-home': atHome }">
      <aside class="set__home">
        <header class="set__head">
          <ui.Button icon-only label="返回应用" title="返回应用" @click="leave"><Icon :icon="ArrowLeft01Icon" :size="18" /></ui.Button>
          <h1>设置</h1>
        </header>
        <div class="set__scroll">
          <p class="ui-hint">修改会立即保存并生效。</p>
          <ui.List v-for="[group, list] in groups" :key="group" :title="group">
            <ui.Row
              v-for="item in list" :key="item.id" link :icon="item.icon" :tone="item.tone"
              :title="item.title" :description="item.description" :on="current?.id === item.id" @click="open(item)"
            />
          </ui.List>
        </div>
      </aside>

      <!-- 右侧：空白态与分类页共用同一棵节点树，由 KimaMorph 补显隐与高度过渡。 -->
      <ui.Morph class="set__morph" :expanded="paneOpen">
        <section class="set__pane">
          <header class="set__head">
            <ui.Button icon-only label="返回" title="返回" class="set__up" @click="up"><Icon :icon="ArrowLeft01Icon" :size="18" /></ui.Button>
            <h1 :title="route.detail || current?.title">{{ route.detail || current?.title }}</h1>
          </header>
          <div ref="scroller" class="set__scroll">
            <div class="set__inner">
              <div class="set__page" data-morph-when="expanded" data-morph-hidden="block">
                <component :is="current?.component" v-if="current" :key="current.id" :app="app" :api="app.api" :ui="ui" :detail="route.detail" :nav="nav" :ids="current.ids" />
              </div>
              <div class="set__blank" data-morph-when="collapsed" data-morph-hidden="fade">
                <ui.Empty :icon="Settings02Icon" title="选择一项设置" text="左边是全部分类" />
              </div>
            </div>
          </div>
        </section>
      </ui.Morph>
    </div>
  </div>
</template>

<style scoped>
.set {
  height: 100%;
  container: set / inline-size;
  /* 设置里有成排的字段：收紧到旧版密度附近，焦点和悬停仍由 Kima 绘制。 */
  --kima-field-height: var(--kima-control-height-2xl);
  --kima-field-padding: var(--kima-space-4);
  --kima-color-input-border: transparent;
  --kima-color-input-bg: var(--soft);
}
.set__grid { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); height: 100%; min-height: 0; }
.set__home, .set__pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
/* 手机：两块叠同一格，选中分类后首页整块让位（与旧版一层层叠一致）。 */
.set__grid .set__home { grid-area: 1 / 1; }
.set__grid .set__morph { grid-area: 1 / 1; }
.set__grid:not(.has-pane) .set__morph { visibility: hidden; pointer-events: none; }
.set__grid.has-pane:not(.has-home) .set__home { display: none; }
.set__pane { container: pane / inline-size; }
.set__morph { display: flex; min-width: 0; min-height: 0; }
.set__head { display: flex; align-items: center; gap: 10px; flex: none; height: 60px; padding: 0 16px; }
.set__head h1 { flex: 1; min-width: 0; margin: 0; font-size: 20px; font-weight: 500; letter-spacing: -.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.set__scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 16px 64px; overscroll-behavior: contain; }
.set__inner { width: 100%; max-width: 720px; margin: 0 auto; }
/* 分类内容与空白态各占一层：显隐通道收放高度，滚动容器始终在场。 */
.set__page, .set__blank { min-width: 0; }
.set__blank { display: grid; place-items: center; min-height: 320px; }
@container set (min-width: 880px) {
  .set__grid { grid-template-columns: 360px minmax(0, 1fr); }
  /* 宽屏是真双栏：两侧各归各格，右侧 Morph 不再叠在首页下面。 */
  .set__grid .set__home { grid-area: 1 / 1 / auto / 2; }
  .set__grid .set__morph { grid-area: 1 / 2 / auto / 3; visibility: visible; pointer-events: auto; }
  .set__grid.has-pane:not(.has-home) .set__home { display: flex; }
  .set__home { background: var(--bg); border-inline-end: 1px solid var(--line-soft); }
  .set__grid:not(.has-detail) .set__up { display: none; }
  .set__pane .set__head { padding: 0 max(28px, calc((100% - 720px) / 2)); }
  .set__pane .set__scroll { padding: 4px 28px 64px; }
}
</style>
