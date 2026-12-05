<!--
一个供应商的详情：照旧前端 ProviderEditor + ProviderModels 的结构重写，只留后端认得的字段。
上面「连接 / 模型」两个页签（旧版三页里的高级设置是 headers/body，后端没有，不搬）；
连接页是 SettingsList + SettingsRow 分组表单，模型页是卡片列表，点卡片在行内展开编辑，新模型走底部弹层。
每次改动把整份 provider emit 出去，由 Providers.vue 落盘。
调用示例：<Provider :provider="selected" :ui="ui" @update="update" @remove="remove" />
-->
<script setup>
import { computed, ref, watch } from 'vue'
import { AiBrain01Icon, ArrowDown01Icon, ArrowUp01Icon, Delete02Icon, PlusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { PROTOCOLS } from './protocols.js'

const props = defineProps({ provider: { type: Object, required: true }, ui: { type: Object, required: true } })
defineOptions({ inheritAttrs: false })                  // 根节点有页面 + 弹层两段，继承不了宿主塞来的属性
const emit = defineEmits(['update', 'remove'])
const ui = props.ui
const Icon = ui.Icon

const tab = ref('connect')
const tabs = [{ value: 'connect', label: '连接' }, { value: 'models', label: '模型' }]
const CONTEXT_PRESETS = [32000, 128000, 200000, 512000, 1000000, 2000000]

/** @typedef {{ id: string, name?: string, context?: number, textTools?: boolean, efforts?: Record<string, unknown> }} ModelEntry */
/** @typedef {{ id: string, name: string, context: number, textTools: boolean }} ModelDraft */
const models = computed(() => /** @type {ModelEntry[]} */ (props.provider.models ?? []))   // 统一成带类型的数组，编辑、排序、删除都读它

/** @param {string} key @param {unknown} value */
function set(key, value) { emit('update', { ...props.provider, [key]: typeof value === 'string' ? value.trim() : value }) }

// 上下文窗口按 K / M 显示（旧版模型卡片同样的写法）。
/** @param {number} [value] */
function formatContext(value) {
    const number = Number(value) || 0
    if (number >= 1000000) return `${number / 1000000}M`
    if (number >= 1000) return `${Math.round(number / 1000)}K`
    return String(number)
}
/** @param {Record<string, unknown>} model */
const efforts = model => (model.efforts ? Object.keys(model.efforts).length : 0)

// --- 模型行内编辑：一次只展开一张卡片，离开时丢掉草稿 ---
// 展开状态按「下标」记，不按 id：配置里可能有重复 id 的旧条目，用 id 会两张卡一起展开或删错行。
const editing = ref(-1)                                  // 正在编辑的模型下标（-1 = 没有）
/** @type {import('vue').Ref<ModelDraft>} */
const draft = ref(blankDraft())
const editError = ref('')

/** @returns {ModelDraft} */
function blankDraft() { return { id: '', name: '', context: 128000, textTools: false } }

/** @param {ModelEntry} model @param {number} index */
function openEditor(model, index) {
    editing.value = index
    draft.value = { id: model.id, name: model.name ?? '', context: model.context ?? 128000, textTools: Boolean(model.textTools) }
    editError.value = ''
}

function closeEditor() { editing.value = -1; editError.value = '' }

// 保存行内编辑：id 不能空、不能和别的模型撞；名字空着就不落字段（显示时回退 id）。
function applyEditor() {
    const id = String(draft.value.id || '').trim()
    const context = Number(draft.value.context)
    if (!id) { editError.value = '模型 ID 不能为空'; return }
    if (!Number.isInteger(context) || context <= 0) { editError.value = '上下文窗口需要填写正整数'; return }
    const list = [...models.value]
    const index = editing.value
    if (list.some((model, at) => at !== index && model.id === id)) { editError.value = '这个模型已经在列表里了'; return }
    const next = {
        ...list[index],
        id,
        name: String(draft.value.name || '').trim() || undefined,
        context,
        ...(draft.value.textTools ? { textTools: true } : { textTools: undefined }),   // false 不落字段，配置里少一行噪音
    }
    list.splice(index, 1, next)
    set('models', list)
    closeEditor()
}

/** @param {number} index @param {number} direction */
function move(index, direction) {
    const list = [...models.value]
    const next = index + direction
    if (next < 0 || next >= list.length) return
    ;[list[index], list[next]] = [list[next], list[index]]
    // 展开的那一行跟着换位置，不因为排序被收起。
    if (editing.value === index) editing.value = next
    else if (editing.value === next) editing.value = index
    set('models', list)
}

/** @param {number} index */
function drop(index) {
    if (editing.value === index) closeEditor()
    else if (editing.value > index) editing.value -= 1   // 删掉前面的行，后面展开的下标要往前挪一格
    set('models', models.value.filter((model, at) => at !== index))
}

// --- 添加模型：底部弹层，填完才写回 ---
const addOpen = ref(false)
const create = ref(blankDraft())

function openAdd() {
    create.value = blankDraft()
    editError.value = ''
    addOpen.value = true
}

function addModel() {
    const id = String(create.value.id || '').trim()
    const context = Number(create.value.context)
    if (!id) { editError.value = '模型 ID 不能为空'; return }
    if (models.value.some(model => model.id === id)) { editError.value = '这个模型已经在列表里了'; return }
    if (!Number.isInteger(context) || context <= 0) { editError.value = '上下文窗口需要填写正整数'; return }
    const model = { id, name: String(create.value.name || '').trim() || undefined, context, ...(create.value.textTools ? { textTools: true } : {}) }
    set('models', [...models.value, model])
    addOpen.value = false
    editError.value = ''
}

function remove() { if (confirm(`删除供应商「${props.provider.name}」和它下面的全部模型？`)) emit('remove') }

// 详情切到别的供应商时收起卡片，避免拿着上一家的草稿。
watch(() => props.provider.name, closeEditor)
</script>

<template>
  <div class="provider-form">
    <ui.Tabs v-model="tab" :items="tabs">
      <template #panel="{ item }">
        <!-- 连接页：名称 / 地址 / 密钥 / 协议，失焦即保存。 -->
        <section v-if="item.value === 'connect'" class="provider-tab" aria-label="供应商连接">
          <ui.List title="连接">
            <ui.Row title="供应商名" description="模型 id 的前缀：供应商名/模型">
              <ui.Field class="provider-control" :model-value="provider.name" label="供应商名" @update:model-value="set('name', $event)" />
            </ui.Row>
            <ui.Row title="请求地址" description="服务给的 API 地址，通常以 /v1 结尾">
              <ui.Field class="provider-control" type="url" :model-value="provider.baseURL" placeholder="https://…/v1" label="请求地址" @update:model-value="set('baseURL', $event)" />
            </ui.Row>
            <ui.Row title="API Key" description="只保存在本机 config.json">
              <ui.Field class="provider-control" type="password" :model-value="provider.apiKey" placeholder="sk-…" label="API Key" @update:model-value="set('apiKey', $event)" />
            </ui.Row>
            <ui.Row title="接口协议" description="和服务提供的接口一致">
              <ui.Select class="provider-control" :model-value="provider.protocol || 'chat'" :options="PROTOCOLS" label="接口协议" @update:model-value="set('protocol', $event)" />
            </ui.Row>
          </ui.List>

          <ui.List title="危险操作">
            <ui.Row title="删除供应商" description="同时移除它下面的全部模型"><ui.Button variant="danger" @click="remove">删除供应商</ui.Button></ui.Row>
          </ui.List>
        </section>

        <!-- 模型页：卡片列表 + 行内编辑 + 底部添加弹层。 -->
        <section v-else class="provider-tab provider-models" aria-label="供应商模型">
          <div class="provider-models__head">
            <div class="provider-models__heading">
              <h2>已添加的模型</h2><span>{{ provider.models?.length ?? 0 }} 个</span>
            </div>
            <ui.Button variant="tonal" @click="openAdd"><Icon :icon="PlusSignIcon" :size="16" />添加模型</ui.Button>
          </div>

          <p v-if="editError && !addOpen" class="provider-models__error" role="alert">{{ editError }}</p>

          <div v-if="provider.models?.length" class="provider-models__list">
            <!-- key 用下标：配置里允许出现重复 id 的旧条目，用 id 做 key 会让 Vue 复用到错误的行。 -->
            <article v-for="(model, index) in provider.models" :key="index" class="model-card">
              <button type="button" class="model-card__main" :aria-expanded="editing === index" :title="`编辑 ${model.name || model.id}`" @click="editing === index ? closeEditor() : openEditor(model, index)">
                <span class="model-card__icon"><Icon :icon="AiBrain01Icon" :size="22" /></span>
                <span class="model-card__copy">
                  <span class="model-card__title">{{ model.name || model.id }}</span>
                  <span v-if="model.name && model.name !== model.id" class="model-card__id">{{ model.id }}</span>
                  <span class="model-card__meta">
                    <span>{{ formatContext(model.context) }}</span>
                    <span v-if="efforts(model)">思考强度 {{ efforts(model) }} 档</span>
                    <span v-if="model.textTools">模拟工具</span>
                    <span v-if="index === 0" class="model-card__default">默认</span>
                  </span>
                </span>
                <Icon class="model-card__chevron" :class="{ 'is-open': editing === index }" :icon="ArrowDown01Icon" :size="16" />
              </button>

              <div v-if="editing === index" class="model-card__editor">
                <!-- kima 的输入框不带可见标签（label 只做无障碍名），所以每个字段自带一行说明，照旧版 model-edit__caption。 -->
                <label class="model-field">
                  <span class="model-field__caption">模型 ID</span>
                  <ui.Field :model-value="draft.id" label="模型 ID" placeholder="例如 deepseek-chat" @update:model-value="draft.id = String($event ?? '')" />
                </label>
                <label class="model-field">
                  <span class="model-field__caption">显示名称</span>
                  <ui.Field :model-value="draft.name" label="显示名称" placeholder="留空则使用模型 ID" @update:model-value="draft.name = String($event ?? '')" />
                </label>
                <label class="model-field">
                  <span class="model-field__caption">上下文窗口</span>
                  <ui.Field :model-value="draft.context" type="number" label="上下文窗口" placeholder="128000" @update:model-value="draft.context = Number($event) || 0" />
                </label>
                <ui.Checkbox v-model="draft.textTools" label="模拟工具（模型不支持原生 tool_calls 时打开：工具说明写进提示词、从回复文本解析调用）" />
                <p class="model-card__hint">上下文按 token 填，常用档位：{{ CONTEXT_PRESETS.map(formatContext).join(' / ') }}</p>
                <div class="model-card__actions">
                  <ui.Button variant="standard" icon-only label="上移模型" title="上移" :disabled="index === 0" @click="move(index, -1)"><Icon :icon="ArrowUp01Icon" :size="17" /></ui.Button>
                  <ui.Button variant="standard" icon-only label="下移模型" title="下移" :disabled="index === provider.models.length - 1" @click="move(index, 1)"><Icon :icon="ArrowDown01Icon" :size="17" /></ui.Button>
                  <ui.Button variant="standard" icon-only label="删除模型" title="删除" @click="drop(index)"><Icon :icon="Delete02Icon" :size="17" /></ui.Button>
                  <span class="model-card__spacer" />
                  <ui.Button variant="text" @click="closeEditor">取消</ui.Button>
                  <ui.Button variant="primary" @click="applyEditor"><Icon :icon="Tick02Icon" :size="16" />保存</ui.Button>
                </div>
              </div>
            </article>
          </div>

          <ui.Empty v-else :icon="AiBrain01Icon" title="还没有模型" text="点「添加模型」，填上服务商给的模型 ID 和上下文窗口" />
        </section>
      </template>
    </ui.Tabs>
  </div>

  <!-- 添加模型：底部弹层（旧版 ProviderModels 的「添加模型」面板）。 -->
  <ui.Dialog :open="addOpen" class="model-sheet" title="添加模型" @update:open="addOpen = $event">
    <div class="model-sheet__form">
      <p class="model-card__hint">模型 ID 是请求里真正发出去的名字；显示名称留空就用 ID。</p>
      <label class="model-field">
        <span class="model-field__caption">模型 ID</span>
        <ui.Field :model-value="create.id" label="模型 ID" placeholder="例如 deepseek-chat" @update:model-value="create.id = String($event ?? '')" />
      </label>
      <label class="model-field">
        <span class="model-field__caption">显示名称</span>
        <ui.Field :model-value="create.name" label="显示名称" placeholder="留空则使用模型 ID" @update:model-value="create.name = String($event ?? '')" />
      </label>
      <label class="model-field">
        <span class="model-field__caption">上下文窗口</span>
        <ui.Field :model-value="create.context" type="number" label="上下文窗口" placeholder="128000" @update:model-value="create.context = Number($event) || 0" />
      </label>
      <ui.Checkbox v-model="create.textTools" label="模拟工具（模型不支持原生 tool_calls 时打开）" />
      <p class="model-card__hint">上下文按 token 填，常用档位：{{ CONTEXT_PRESETS.map(formatContext).join(' / ') }}</p>
      <p v-if="editError" class="provider-models__error" role="alert">{{ editError }}</p>
    </div>
    <template #footer>
      <ui.Button variant="text" @click="addOpen = false">取消</ui.Button>
      <ui.Button variant="primary" @click="addModel">添加</ui.Button>
    </template>
  </ui.Dialog>
</template>

<style scoped>
/* 旧版 ProviderEditor.scss + ProviderModels.scss：页签列表在上、内容随页面滚动；控件宽 300px。 */
.provider-form { display: flex; min-width: 0; flex: 1; flex-direction: column; }
.provider-form :deep(.kima-tabs__tab) { font-size: 14px; font-weight: 550; }
.provider-tab { display: flex; min-width: 0; flex-direction: column; gap: 24px; }
.provider-control { width: 300px; max-width: 100%; }

.provider-models__head { display: flex; min-height: 40px; align-items: center; justify-content: space-between; gap: 16px; padding-inline: 4px; }
.provider-models__heading { display: flex; min-width: 0; align-items: center; gap: 8px; }
.provider-models__heading h2 { margin: 0; color: var(--muted); font-size: 13px; font-weight: 500; }
.provider-models__heading span { color: var(--muted); font-size: 13px; }
.provider-models__list { display: grid; align-content: start; gap: 8px; }
.provider-models__error { margin: 0; padding: 0 6px; color: var(--danger); font-size: 13px; }

/* 模型卡片：软底圆角卡片，主行可点开编辑，展开区和主行之间一条细线。 */
.model-card { display: grid; min-width: 0; overflow: hidden; border-radius: 20px; background: var(--soft); }
.model-card__main {
  display: flex; width: 100%; min-width: 0; align-items: center; gap: 12px; padding: 16px;
  border: 0; background: transparent; color: var(--text); font: inherit; text-align: left; cursor: pointer;
}
.model-card__main:hover { background: var(--soft-strong); }
.model-card__icon { display: grid; flex: 0 0 40px; height: 40px; place-items: center; color: var(--accent); }
.model-card__copy { display: grid; min-width: 0; flex: 1; gap: 4px; }
.model-card__title { overflow: hidden; font-size: 15px; font-weight: 650; line-height: 22px; text-overflow: ellipsis; white-space: nowrap; }
.model-card__id { overflow: hidden; color: var(--muted); font-size: 12px; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; }
.model-card__meta { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.model-card__meta > span { padding: 2px 6px; border-radius: 5px; background: var(--soft-strong); color: var(--muted); font-size: 10px; line-height: 16px; }
.model-card__meta > .model-card__default { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
.model-card__chevron { flex: none; color: var(--faint); transition: transform .18s ease; }
.model-card__chevron.is-open { transform: rotate(180deg); }
.model-card__editor { display: grid; gap: 14px; padding: 16px 20px 18px; border-top: .5px solid var(--line); }
/* 表单字段的可见标题：kima 输入框把 label 只当无障碍名，这里补旧版 model-edit__caption 的排版。 */
.model-field { display: grid; gap: 6px; }
.model-field__caption { color: var(--muted); font-size: 13px; font-weight: 500; line-height: 20px; }
.model-card__hint { margin: 0; color: var(--faint); font-size: 12px; line-height: 18px; }
.model-card__actions { display: flex; align-items: center; gap: 8px; }
.model-card__spacer { flex: 1; }

.model-sheet__form { display: grid; gap: 14px; }

@container set (max-width: 560px) {
  .provider-control { width: 100%; }
  .model-card__editor { padding-inline: 16px; }
}
</style>

<style>
/* 添加模型弹层压到底部，和供应商类型面板同一形态（旧版 placement=bottom）。
 * class 落在 kima 的 dialog 根上，面板是组件内部元素，所以这条不能 scoped。 */
.model-sheet.kima-dialog { place-items: end stretch; padding: 0; }
.model-sheet .kima-dialog__positioner { width: 100%; max-width: none; }
.model-sheet .kima-dialog__panel {
  width: min(100%, 560px); max-width: 560px; margin-inline: auto;
  border-radius: 20px 20px 0 0; padding-bottom: calc(var(--kima-space-6) + env(safe-area-inset-bottom));
}
</style>
