<!--
模型供应商列表：结构照大重构前旧前端 ProviderList.vue（RikkaHub 的 SettingProviderPage）。
搜索框 + 圆形添加钮 → 数量提示 → 卡片列表（图标 / 名字 / 地址 / 标签行 / 箭头）→ 空态；
点添加在底部弹层里选接口类型，选完先拿一份还没落盘的草稿进详情，第一次改动才写进 config.providers。
调用示例（设置页分类组件，由 Page.vue 渲染）：
  <Providers :api="app.api" :ui="ui" :detail="route.detail" :nav="nav" />
整份 providers 用 settings.set 写回；改名时把 models.chat / compact 里「旧名/模型」的指向前缀一起改掉。
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowRight01Icon, Globe02Icon, PlusSignIcon, Search01Icon } from '@hugeicons/core-free-icons'
import Provider from './Provider.vue'
import { PROTOCOLS, protocolLabel } from './protocols.js'

const props = defineProps({
    api: { type: Object, required: true },
    ui: { type: Object, required: true },
    detail: { type: String, default: '' },
    nav: { type: Object, required: true },
})
// 页面有多段根节点（列表 / 详情 / 弹层），继承不了宿主塞来的 app / ids 等属性，显式关掉免得刷警告。
defineOptions({ inheritAttrs: false })
const ui = props.ui
const Icon = ui.Icon

/** @typedef {{ name: string, baseURL?: string, apiKey?: string, protocol?: string, enabled?: boolean, stream?: boolean, models?: Array<Record<string, any>> }} ProviderEntry */
/** @type {import('vue').Ref<Record<string, any> | null>} */
const config = ref(null)
/** @type {import('vue').Ref<ProviderEntry | null>} */
const pending = ref(null)                              // 新供应商草稿：改过一次才落盘，返回时不会留下空条目
const query = ref('')
const error = ref('')
const addOpen = ref(false)

/** @type {import('vue').ComputedRef<ProviderEntry[]>} */
const providers = computed(() => config.value?.providers ?? [])
const filtered = computed(() => {
    const needle = query.value.trim().toLowerCase()        // 搜索对比名字和地址，和旧版一致
    return providers.value.filter(item => `${item.name} ${item.baseURL ?? ''}`.toLowerCase().includes(needle))
})
const selected = computed(() => {
    if (!props.detail) return null
    return providers.value.find(item => item.name === props.detail)
        ?? (pending.value?.name === props.detail ? pending.value : null)   // 草稿还没进 providers，详情用它渲染
})

async function load() { config.value = await props.api.op('settings.get') }

/** @param {ProviderEntry[]} list */
async function write(list) {
    error.value = ''
    try {
        config.value = await props.api.op('settings.set', { key: 'providers', value: list })
        return true
    } catch (item) {
        error.value = item instanceof Error ? item.message : String(item)
        return false
    }
}

// --- 添加：先选接口类型，草稿等第一次改动才写回 ---
/** @param {string} value */
function add(value) {
    const type = PROTOCOLS.find(item => item.value === value) ?? PROTOCOLS[0]
    let name = type.label                                 // 名字按接口类型起，重名就加序号
    for (let index = 2; providers.value.some(item => item.name === name); index++) name = `${type.label} ${index}`
    pending.value = { name, baseURL: type.url, apiKey: '', protocol: type.value, models: [] }
    query.value = ''
    addOpen.value = false
    props.nav.open(name)
}

// 离开草稿的详情（返回、换到别的供应商）时丢掉它，避免下次进来还挂着一份没保存的。
watch(() => props.detail, next => {
    if (pending.value && next !== pending.value.name) pending.value = null
})
onBeforeUnmount(() => {
    if (props.detail === pending.value?.name) pending.value = null
})

// --- 保存一个供应商：改名查重、首次落盘、同步模型指向 ---
/** @param {ProviderEntry} next */
async function update(next) {
    const before = selected.value
    if (!before) return
    const others = providers.value.filter(item => item.name !== before.name)    // 改名时用它查重，排除自己
    if (!next.name) { error.value = '名称不能为空'; return }
    if (others.some(item => item.name === next.name)) { error.value = `已经有叫「${next.name}」的供应商了`; return }

    if (before === pending.value) {                       // 草稿第一次改动：插到列表最前面并落盘
        pending.value = null
        if (!await write([next, ...providers.value])) return
    } else if (!await write(providers.value.map(item => item === before ? next : item))) return

    if (next.name === before.name) return
    await renameTargets(before.name, next.name)
    props.nav.open(next.name)
}

// models.chat / compact 存的是「供应商/模型」，改名后把前缀一起换掉；指向已删模型的置空。
/** @param {string} from @param {string} to */
async function renameTargets(from, to) {
    const current = config.value
    if (!current?.models) return
    const models = { ...current.models }
    for (const task of Object.keys(models)) {
        const value = models[task]
        if (typeof value !== 'string' || !value.startsWith(`${from}/`)) continue
        const modelId = value.slice(from.length + 1)
        const next = /** @type {ProviderEntry} */ (providers.value.find(item => item.name === to) ?? { name: to, models: [] })
        models[task] = (next.models ?? []).some(model => model.id === modelId) ? `${to}/${modelId}` : ''
    }
    config.value = await props.api.op('settings.set', { key: 'models', value: models })
}

// --- 删除：草稿直接丢掉；已保存的从列表移除并清掉模型指向 ---
async function remove() {
    const current = selected.value
    if (!current) return
    if (current === pending.value) {
        pending.value = null
        props.nav.back()
        return
    }
    if (!await write(providers.value.filter(item => item !== current))) return
    const models = { ...(config.value?.models ?? {}) }
    for (const task of Object.keys(models)) {
        if (typeof models[task] === 'string' && models[task].startsWith(`${current.name}/`)) models[task] = ''
    }
    config.value = await props.api.op('settings.set', { key: 'models', value: models })
    props.nav.back()
}

onMounted(load)
</script>

<template>
  <p v-if="error" class="ui-error" role="alert">{{ error }}</p>

  <!-- 列表态：搜索 + 添加 → 数量 → 卡片 → 空态（旧版 ProviderList 的顺序）。 -->
  <section v-if="!detail" class="provider-list" aria-label="模型供应商">
    <div class="provider-list__head">
      <ui.Search v-model="query" class="provider-list__search" placeholder="搜索供应商" label="搜索供应商" />
      <ui.Button icon-only variant="tonal" label="添加供应商" title="添加供应商" class="provider-list__add" @click="addOpen = true">
        <Icon :icon="PlusSignIcon" :size="24" />
      </ui.Button>
    </div>
    <p v-if="config" class="provider-list__count">{{ query.trim() ? `找到 ${filtered.length} 个供应商` : `${providers.length} 个供应商` }}</p>

    <div v-if="filtered.length" class="provider-list__cards">
      <ui.Card
        v-for="item in filtered" :key="item.name" :icon="Globe02Icon" :title="item.name"
        :subtitle="item.baseURL || '还没填请求地址'"
        :off="item.enabled === false"
        :tags="[protocolLabel(item.protocol || 'chat'), `${item.models?.length ?? 0} 个模型`, item.enabled === false ? '已停用' : '', item.apiKey ? '' : '缺少 API Key']"
        @click="nav.open(item.name)"
      />
    </div>

    <ui.Empty
      v-else-if="config" :icon="query.trim() ? Search01Icon : Globe02Icon"
      :title="query.trim() ? '没有找到供应商' : '连接你的第一个模型服务'"
      :text="query.trim() ? '换一个名称或地址试试' : '选择接口类型，再填写地址和密钥'"
    >
      <ui.Button v-if="query.trim()" variant="text" @click="query = ''">清除搜索</ui.Button>
    </ui.Empty>
  </section>

  <!-- 详情态：交给 Provider.vue 的分页表单。 -->
  <Provider v-else-if="selected" :key="selected.name" :provider="selected" :ui="ui" @update="update" @remove="remove" />
  <ui.Empty v-else-if="config" :icon="Globe02Icon" title="这个供应商已经不在了">
    <ui.Button @click="nav.back()">返回供应商列表</ui.Button>
  </ui.Empty>

  <!-- 底部弹层：选接口类型（旧版 Dialog placement=bottom）。 -->
  <ui.Dialog :open="addOpen" class="provider-sheet" title="添加供应商" size="small" @update:open="addOpen = $event">
    <p class="provider-sheet__hint">选择模型服务使用的接口类型</p>
    <div class="provider-sheet__types">
      <button v-for="type in PROTOCOLS" :key="type.value" type="button" class="provider-sheet__type" @click="add(type.value)">
        <span class="provider-sheet__type-icon"><Icon :icon="Globe02Icon" :size="24" /></span>
        <span class="provider-sheet__type-copy"><strong>{{ type.label }}</strong><small>{{ type.hint }}</small></span>
        <Icon :icon="ArrowRight01Icon" :size="18" />
      </button>
    </div>
  </ui.Dialog>
</template>

<style scoped>
/* 旧版 ProviderList.scss：搜索在上，卡片独立圆角，类型选择用底部面板。 */
.provider-list { display: grid; gap: 12px; }
.provider-list__head { display: flex; align-items: center; gap: 12px; }
.provider-list__search { flex: 1; min-width: 0; }
/* 圆形添加钮：旧版 app-add-button 56px 圆钮；kima 的 icon-only 自带方形命中区，这里定成圆形。 */
.provider-list__add { width: 56px; height: 56px; min-width: 56px; border-radius: 50%; padding: 0; }
.provider-list__count { margin: 0; padding: 2px 4px; color: var(--muted); font-size: 12px; }
.provider-list__cards { display: grid; gap: 8px; }
/* 每张供应商卡片是独立软底圆角块（旧版 provider-row：104px 高、16px 内边距、20px 圆角）。
 * 图标块与设置首页统一 40px / 12px 圆角，不再单开 44px 一档。 */
.provider-list__cards :deep(.ui-card) { min-height: 104px; padding: 16px; border-radius: var(--card-radius, 20px); background: var(--soft); }
.provider-list__cards :deep(.ui-card:hover) { background: var(--soft-strong); }
.provider-list__cards :deep(.ui-tags > span) { border-radius: 6px; font-size: 11px; }

.provider-sheet__hint { margin: 0 0 16px; color: var(--muted); font-size: 14px; }
.provider-sheet__types { display: grid; gap: 2px; }
.provider-sheet__type {
  display: flex; width: 100%; align-items: center; gap: 12px; padding: 16px;
  border: 0; border-radius: 4px; background: var(--soft-strong); color: var(--text);
  font: inherit; text-align: left; cursor: pointer;
}
.provider-sheet__type:first-child { border-top-left-radius: 20px; border-top-right-radius: 20px; }
.provider-sheet__type:last-child { border-bottom-left-radius: 20px; border-bottom-right-radius: 20px; }
.provider-sheet__type:hover { background: color-mix(in srgb, var(--accent) 14%, transparent); }
.provider-sheet__type-icon { display: grid; flex: 0 0 40px; height: 40px; place-items: center; color: var(--accent); }
.provider-sheet__type-copy { display: grid; min-width: 0; flex: 1; gap: 4px; }
.provider-sheet__type-copy strong { font-size: 16px; font-weight: 600; }
.provider-sheet__type-copy small { color: var(--muted); font-size: 12px; line-height: 18px; }

@media (max-width: 767px) {
  .provider-sheet__type { padding: 14px 12px; }
}
</style>

<style>
/* kima 的 dialog 是居中模态；这里把它压到底部当弹层（旧版 placement=bottom）。
 * class 落在 dialog 根上（data-v 由 Vue 补），面板是 kima 内部元素，所以这条不 scoped。 */
.provider-sheet.kima-dialog { place-items: end stretch; padding: 0; }
.provider-sheet .kima-dialog__positioner { width: 100%; max-width: none; }
.provider-sheet .kima-dialog__panel {
  width: min(100%, 560px); max-width: 560px; margin-inline: auto;
  border-radius: 20px 20px 0 0; padding-bottom: calc(var(--kima-space-6) + env(safe-area-inset-bottom));
}
</style>
