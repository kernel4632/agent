<!--
MCP 服务（设置页分类）：照大重构前旧前端 MCPList / MCPEditor 的结构重写。
列表态：顶部一句说明和「添加服务」按钮；下面一张卡片，每行是链接图标、名称、地址（连接失败时换成失败原因）、状态和箭头；
空态只有一行文字。点一行进详情（#/settings/mcp/<名字>）。
详情态：基本设置（启用、名称、地址、传输方式）和危险操作（删除），字段失焦即保存；headers 等表单里没有的字段原样保留。
整份列表用 mcp.save 写回 config.mcp；开关走 mcp.open / mcp.close，开的时候后端会真的连一次：
失败原因由后端记在 mcp.list 的 states 里，列表行就地显示「连接失败：原因」，停用后自动清掉。
旧版的「本机识别 + 批量导入」「连接测试」「stdio 命令」没有对应后端，未搬。
调用示例（设置页按 shell.pages 登记后渲染）：
  <Panel :app="app" :ui="ui" :detail="detail" :nav="nav" />
地址：#/settings/mcp 列表，#/settings/mcp/<名字> 详情。
-->
<script setup>
import { computed, onMounted, ref, resolveDynamicComponent } from 'vue'
import { ArrowRight01Icon, Link01Icon, PlusSignIcon } from '@hugeicons/core-free-icons'

const props = defineProps({
    app: { type: Object, required: true },
    ui: { type: Object, required: true },
    detail: { type: String, default: '' },
    nav: { type: Object, required: true },
})
// 设置页除了这四个 props 还会带 api / ids：这里不接，也不让它们落到根节点上（根是多个 section，会报 attribute 警告）。
defineOptions({ inheritAttrs: false })
const ui = props.ui
const Icon = ui.Icon
// kima 组件登记在宿主 app 上，按名字取（同 settings/frontend/ui.js 的套路）。
// 列表行要两行文字、失败原因变色和行尾的状态+箭头，kit 的 Card 是一个整体，接管不了这些槽，所以直接取 KimaListItem。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))
const ListRow = kima('KimaListItem')
const Dialog = kima('KimaDialog')

/** @typedef {{ name: string, url?: string, transport?: 'http' | 'sse', headers?: Record<string, string>, enabled?: boolean }} McpEntry */
/** @typedef {{ enabled?: boolean, connected?: boolean, error?: string }} McpState */

/** @type {import('vue').Ref<Array<McpEntry> | null>} */
const list = ref(null)
/** @type {import('vue').Ref<Record<string, McpState>>} */
const states = ref({})
const error = ref('')
const busy = ref(false)            // 开关正在连/断，期间不给再点
const asking = ref(false)          // 删除确认框
/** @type {import('vue').Ref<Record<string, string>>} */
const failed = ref({})             // 本地记下的失败原因：mcp.open 直接返回原因，mcp.list 每次重读再顶上来

const transports = [
    { value: 'http', label: 'Streamable HTTP（http）' },
    { value: 'sse', label: 'Server-Sent Events（sse）' },
]
const selected = computed(() => list.value?.find(item => item.name === props.detail) ?? null)

/** @param {unknown} err */
const reason = err => err instanceof Error ? err.message : String(err)

// --- 读列表和每条连接的状态（enabled / connected / 最近一次失败原因）---
async function load() {
    const result = /** @type {{ list?: McpEntry[], states?: Record<string, McpState> }} */ (
        await props.app.api.op('mcp.list', { id: props.app.api.id() })
    )
    list.value = result.list ?? []
    states.value = result.states ?? {}
}

// --- 整份写回；成功后重读，把后端刚连出来的状态一起带回来 ---
/** @param {McpEntry[]} next @returns {Promise<boolean>} */
async function save(next) {
    error.value = ''
    try {
        await props.app.api.op('mcp.save', { mcp: next })
        failed.value = {}                              // 配置变了，之前那次连接失败不再作数；新原因由随后的 mcp.list 给出
        await load()
        return true
    } catch (err) {
        error.value = reason(err)
        return false
    }
}

// --- 列表行：失败优先，其次看启用状态；失败原因就地显示在地址那一行 ---
/** @param {McpEntry} item */
const failure = item => failed.value[item.name] ?? states.value[item.name]?.error ?? ''
/** @param {McpEntry} item */
const stateText = item => failure(item) ? '连接失败' : item.enabled === false ? '已停用' : '已启用'
/** @param {McpEntry} item */
const stateClass = item => failure(item) ? 'is-fail' : item.enabled === false ? '' : 'is-on'

// --- 新建一条空连接，名字避开已有的；URL 空着先不启用，填好地址再开 ---
async function add() {
    let name = 'mcp'
    for (let index = 2; list.value?.some(item => item.name === name); index++) name = `mcp-${index}`
    const ok = await save([...(list.value ?? []), { name, url: '', transport: 'http', enabled: false }])
    if (ok) props.nav.open(name)
}

// --- 详情字段失焦即写回；改名时整条换掉，成功后地址跟着换成新名字 ---
/** @param {McpEntry} next */
async function update(next) {
    const current = selected.value
    if (!current) return
    if (!next.name) { error.value = '名称不能为空'; return }
    if (next.name !== current.name && list.value?.some(item => item.name === next.name)) {
        error.value = `已经有叫「${next.name}」的连接了`
        return
    }
    const before = current.name
    if (!await save((list.value ?? []).map(item => item === current ? next : item))) return
    if (next.name !== before) props.nav.open(next.name)
}

/** @param {string} key @param {string | boolean} value */
function set(key, value) {
    const current = selected.value
    if (!current) return
    update({ ...current, [key]: typeof value === 'string' ? value.trim() : value })
}

// --- 启用时让后端真的连一次：连不上就留在配置里并记下原因，列表上能看到「连接失败」---
/** @param {boolean} enabled */
async function setEnabled(enabled) {
    const current = selected.value
    if (!current) return
    error.value = ''
    busy.value = true
    try {
        const result = /** @type {{ connected?: boolean, error?: string }} */ (
            await props.app.api.op(enabled ? 'mcp.open' : 'mcp.close', { id: props.app.api.id(), name: current.name })
        )
        // 后端把原因放在返回值里（mcp.list 的 states 在保存后重新刷新，失败原因也记在了后端），两边都认。
        if (result?.error) failed.value = { ...failed.value, [current.name]: result.error }
        else failed.value = { ...failed.value, [current.name]: '' }
        await load()
    } catch (err) {
        error.value = reason(err)
    } finally {
        busy.value = false
    }
}

async function remove() {
    const current = selected.value
    if (!current) return
    asking.value = false
    if (!await save((list.value ?? []).filter(item => item !== current))) return
    props.nav.back()
}

onMounted(() => {
    load().catch(err => { error.value = reason(err); list.value = null })
})
</script>

<template>
  <p v-if="error" class="ui-error" role="alert">{{ error }}</p>

  <section v-if="!detail" class="mcp__list" aria-label="MCP 服务">
    <header class="mcp__head">
      <p class="mcp__lead">连接外部工具服务，让模型可以调用浏览器、数据库或其他本地能力。</p>
      <ui.Button variant="primary" @click="add"><Icon :icon="PlusSignIcon" :size="18" />添加服务</ui.Button>
    </header>

    <div v-if="list?.length" class="mcp__card">
      <component
        :is="ListRow"
        v-for="item in list"
        :key="item.name"
        class="mcp__row"
        :class="{ 'is-fail': failure(item) }"
        :label="item.name"
        :supporting="failure(item) ? `连接失败：${failure(item)}` : (item.url || '未配置地址')"
        role="button"
        tabindex="0"
        @click="nav.open(item.name)"
        @keydown.enter.prevent="nav.open(item.name)"
      >
        <template #leading>
          <span class="mcp__tile" aria-hidden="true"><Icon :icon="Link01Icon" :size="20" /></span>
        </template>
        <template #trailing>
          <span class="mcp__state" :class="stateClass(item)">{{ stateText(item) }}</span>
          <span class="mcp__arrow" aria-hidden="true"><Icon :icon="ArrowRight01Icon" :size="16" /></span>
        </template>
      </component>
    </div>
    <p v-else-if="list" class="mcp__empty">还没有 MCP 服务。先添加一个外部工具服务。</p>
  </section>

  <section v-else-if="selected" class="mcp__detail" aria-label="MCP 服务详情">
    <ui.List title="基本设置" :note="failure(selected) ? `连接失败：${failure(selected)}` : ''">
      <ui.Row title="启用此服务" description="关闭后保留配置，但不会加载它的工具">
        <ui.Switch
          :model-value="selected.enabled !== false" :disabled="!selected.url || busy"
          label="启用此服务" @update:model-value="setEnabled"
        />
      </ui.Row>
      <ui.Row title="服务名称" description="用于在工具列表里识别这个服务">
        <ui.Field class="mcp__control" :model-value="selected.name" label="服务名称" @update:model-value="set('name', $event)" />
      </ui.Row>
      <ui.Row title="服务地址" description="MCP 服务的 SSE 或 HTTP 地址">
        <ui.Field
          class="mcp__control" type="url" :model-value="selected.url"
          placeholder="https://example.com/mcp" label="服务地址" @update:model-value="set('url', $event)"
        />
      </ui.Row>
      <ui.Row title="传输方式" description="和服务端支持的方式一致">
        <ui.Select
          class="mcp__control" :model-value="selected.transport || 'http'"
          :options="transports" label="传输方式" @update:model-value="set('transport', $event)"
        />
      </ui.Row>
    </ui.List>

    <ui.List title="危险操作">
      <ui.Row title="删除此服务" description="从配置里移除这条 MCP 连接">
        <ui.Button variant="danger" @click="asking = true">删除</ui.Button>
      </ui.Row>
    </ui.List>

    <component
      :is="Dialog"
      :open="asking"
      size="small"
      title="删除 MCP 服务"
      description="这个 MCP 服务会从列表中移除。"
      @update:open="asking = $event"
    >
      <template #footer>
        <ui.Button @click="asking = false">取消</ui.Button>
        <ui.Button variant="danger" @click="remove">删除</ui.Button>
      </template>
    </component>
  </section>

  <div v-else-if="list" class="mcp__missing">
    <p>这个 MCP 服务已经不存在了。</p>
    <ui.Button @click="nav.back()">返回服务列表</ui.Button>
  </div>
</template>

<style scoped>
/* 列表：说明 + 添加钮，下面一张卡片装所有行（旧版 mcp-list / mcp-list__card）。 */
.mcp__list { display: flex; flex-direction: column; gap: 16px; }
.mcp__head { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
.mcp__lead { flex: 1; margin: 0; color: var(--muted); font-size: 14px; line-height: 22px; }
.mcp__card { overflow: hidden; border-radius: var(--card-radius, 20px); background: var(--soft); }
.mcp__row + .mcp__row { border-top: .5px solid var(--line-soft); }
/* 行内容走 KimaListItem 的 label / supporting 槽，失败时把 supporting 换成危险色（旧版 mcp-row__error）。 */
.mcp__row.is-fail :deep(.kima-list-item__supporting) { color: var(--danger); }
.mcp__tile {
  display: grid;
  width: 40px;
  height: 40px;
  flex: none;
  place-items: center;
  border-radius: 12px;
  background: color-mix(in srgb, var(--success) 14%, transparent);
  color: var(--success);
}
.mcp__state { color: var(--faint); font-size: 13px; line-height: 20px; white-space: nowrap; }
.mcp__state.is-on { color: var(--success); }
.mcp__state.is-fail { color: var(--danger); }
.mcp__arrow { display: grid; margin-left: 8px; color: var(--faint); }
.mcp__empty {
  margin: 0;
  padding: 40px 20px;
  border-radius: var(--card-radius, 20px);
  background: var(--soft);
  color: var(--muted);
  text-align: center;
  font-size: 14px;
}

/* 详情：控件定宽和旧版 mcp-control 一致，窄屏铺满。 */
.mcp__control { width: 300px; max-width: 100%; }
.mcp__missing { display: grid; justify-items: start; gap: 16px; padding: 24px; border-radius: var(--card-radius, 20px); background: var(--soft); }
.mcp__missing p { margin: 0; color: var(--muted); font-size: 14px; }

/* 设置页在窄容器里（Page 定义的 set 容器）：控件换到标题下面并占满整行，
   和 settings kit 想要的窄屏行为一致；kit 里的 pane 容器名在重构后没再声明，这里直接认 set。 */
@container set (max-width: 560px) {
  .mcp__detail :deep(.kima-list-item) { flex-wrap: wrap; }
  .mcp__detail :deep(.kima-list-item__trailing) { flex-basis: 100%; min-width: 0; justify-content: flex-start; }
  .mcp__detail :deep(.ui-row__control) { width: 100%; justify-content: flex-start; }
  .mcp__control { width: 100%; }
}

@media (max-width: 767px) {
  .mcp__head { align-items: flex-start; flex-direction: column; gap: 12px; }
  .mcp__state { display: none; }
  .mcp__control { width: 100%; }
}
</style>
