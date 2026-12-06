<!--
设置页，照大重构前旧前端 SettingsView 的层栈结构：
设置是覆盖整个工作区的一层，首页和分类页都是完整的页面（各带顶栏返回钮与大标题），
点一行新页从右侧滑入盖住旧页，返回时滑出——所有内容限宽 800px 在整页里居中，没有左右分栏。
地址：#/settings 首页，#/settings/<分类>，#/settings/<分类>/<详情>。分类来自 shell.pages（parent: 'settings'），
后端登记了表单却没有专门页面的，自动成为「扩展设置」组里的一页，用 Form 渲染。
页面滑入滑出交给 KimaMorph 的位移通道（等价旧版 translateX 过渡），底下的页面保持原位和滚动位置。
-->
<script setup>
import { computed, ref, watch } from 'vue'
import { ArrowLeft01Icon, SlidersHorizontalIcon } from '@hugeicons/core-free-icons'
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

const nav = computed(() => ({
    open: /** @param {string} detail */ detail => props.shell.go(`#/settings/${route.value.id}/${encodeURIComponent(detail)}`),
    back: () => up(),
}))

/** @param {Record<string, any>} item */
function open(item) { props.shell.go(`#/settings/${item.id}`) }
function up() { props.shell.go(route.value.detail ? `#/settings/${route.value.id}` : '#/settings') }
function leave() { props.shell.go(props.shell.state.back || '#/') }

// 换页时把新页滚回顶部，避免停在上一页的位置。
/** @type {import('vue').Ref<HTMLElement | null>} */
const scroller = ref(null)
watch(() => props.shell.category, () => scroller.value?.scrollTo?.(0, 0))
</script>

<template>
  <div class="set">
    <!-- 底层：设置首页。分组卡片流，整页限宽居中（旧版 settings-home）。
         分类页盖在上面时底层同时 inert + aria-hidden：外观上已被盖住，键盘和读屏不能还停在它的「返回应用」上
         （旧版层栈也是只让最上层可交互）。 -->
    <section class="set__page" :inert="Boolean(current)" :aria-hidden="current ? 'true' : undefined">
      <header class="set__head">
        <div class="set__head-inner">
          <div class="set__actions">
            <ui.Button icon-only label="返回应用" title="返回应用" @click="leave"><Icon :icon="ArrowLeft01Icon" :size="18" /></ui.Button>
          </div>
          <div class="set__heading">
            <h1>设置</h1>
          </div>
          <p class="set__hint">所有修改会实时保存并生效。</p>
        </div>
      </header>
      <div ref="scroller" class="set__scroll">
        <section v-for="[group, list] in groups" :key="group" class="set__group">
          <h2 class="set__group-label">{{ group }}</h2>
          <div class="set__card">
            <ui.Row
              v-for="item in list" :key="item.id" link :icon="item.icon" :tone="item.tone"
              :title="item.title" :description="item.description" @click="open(item)"
            />
          </div>
        </section>
      </div>
    </section>

    <!-- 上层：分类页与详情。整个页面从右侧滑入盖住首页（旧版 translateX 过渡），
         底下的页面保持原位和滚动位置；Morph 原语的显隐通道只有垂直位移，水平层栈仍用旧版同款过渡。 -->
    <Transition name="set-slide">
      <section v-if="current" class="set__page set__page--detail">
        <header class="set__head">
          <div class="set__head-inner">
            <div class="set__actions">
              <ui.Button icon-only label="返回" title="返回" @click="up"><Icon :icon="ArrowLeft01Icon" :size="18" /></ui.Button>
            </div>
            <div class="set__heading">
              <h1 :title="route.detail || current.title">{{ route.detail || current.title }}</h1>
            </div>
          </div>
        </header>
        <div class="set__scroll">
          <component :is="current.component" :key="current.id" :app="app" :api="app.api" :ui="ui" :detail="route.detail" :nav="nav" :ids="current.ids" />
        </div>
      </section>
    </Transition>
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
/* 每页独立占满工作区；内容统一限宽 800px 在整页里居中——旧版 settings-width。 */
.set__page { position: absolute; inset: 0; display: flex; flex-direction: column; min-height: 0; background: var(--bg); }
.set__head { flex: none; padding: 12px 24px 0; }
.set__head-inner { width: 100%; max-width: 800px; margin-inline: auto; }
.set__actions { display: flex; min-height: 48px; align-items: center; }
.set__heading { padding: 4px 4px 20px; }
.set__heading h1 { margin: 0; font-size: 32px; font-weight: 400; line-height: 40px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.set__hint { margin: -14px 0 18px; padding: 0 4px; color: var(--muted); font-size: 13px; line-height: 20px; }
.set__scroll { min-height: 0; flex: 1; overflow-y: auto; padding: 8px 24px 48px; overscroll-behavior: contain; }
.set__scroll > * { width: 100%; max-width: 800px; margin-inline: auto; }
/* 分类页盖在首页上，从右侧滑入（旧版 translateX 通道）。 */
.set__page--detail { z-index: 2; }
.set-slide-enter-active { transition: transform .22s ease-out; }
.set-slide-leave-active { transition: transform .18s ease-in; }
.set-slide-enter-from, .set-slide-leave-to { transform: translateX(100%); }
@media (prefers-reduced-motion: reduce) {
  .set-slide-enter-active, .set-slide-leave-active { transition-duration: .01ms; }
}
/* 首页分组卡片流：旧版 settings-group / settings-card 几何。 */
.set__group { display: flex; flex-direction: column; gap: 12px; }
.set__group + .set__group { margin-top: 24px; }
.set__group-label { margin: 0; padding: 0 8px; color: var(--muted); font-size: 13px; font-weight: 600; line-height: 18px; letter-spacing: .02em; }
.set__card { overflow: hidden; border-radius: var(--card-radius, 20px); background: var(--soft); }
@media (max-width: 767px) {
  .set__head { padding: 8px 20px 0; }
  .set__actions { min-height: 44px; }
  .set__heading { padding-bottom: 16px; }
  .set__heading h1 { font-size: 28px; line-height: 36px; }
  .set__scroll { padding: 8px 20px 32px; }
}
</style>
