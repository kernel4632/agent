<!--
一个供应商的详情：照旧前端 ProviderEditor + ProviderModels 的结构重写。
上面「连接 / 模型」两个页签（旧版三页里的高级设置是 headers/body，后端没有，不搬）；
连接页是 SettingsList + SettingsRow 分组表单（启用开关、名称、地址、密钥、协议、流式），
模型页是卡片列表，点卡片在行内展开 ModelEditor，新模型走底部弹层。
每次改动把整份 provider emit 出去，由 Providers.vue 落盘。
调用示例：<Provider :provider="selected" :ui="ui" @update="update" @remove="remove" />
-->
<script setup>
import { computed, ref, watch } from 'vue'
import { AiBrain01Icon, ArrowDown01Icon, ArrowUp01Icon, Delete02Icon, PlusSignIcon } from '@hugeicons/core-free-icons'
import ModelEditor from './ModelEditor.vue'
import { PROTOCOLS } from './protocols.js'

const props = defineProps({ provider: { type: Object, required: true }, ui: { type: Object, required: true } })
defineOptions({ inheritAttrs: false })                  // 根节点有页面 + 弹层两段，继承不了宿主塞来的属性
const emit = defineEmits(['update', 'remove'])
const ui = props.ui
const Icon = ui.Icon

const tab = ref('connect')
const tabs = [{ value: 'connect', label: '连接' }, { value: 'models', label: '模型' }]
// 供应商没写 enabled / stream 时都按旧版默认值处理：启用、流式。
const enabled = computed(() => props.provider.enabled !== false)
const stream = computed(() => props.provider.stream !== false)

/** @typedef {{ id: string, name?: string, context?: number, textTools?: boolean, capabilities?: string[], efforts?: Record<string, unknown> }} ModelEntry */
const models = computed(() => /** @type {ModelEntry[]} */ (props.provider.models ?? []))   // 统一成带类型的数组，编辑、排序、删除都读它

/** @param {string} key @param {unknown} value */
function set(key, value) { emit('update', { ...props.provider, [key]: typeof value === 'string' ? value.trim() : value }) }

// 开关写回时用默认值省略：开/流式是默认态，配置里只留关掉的那一行。
/** @param {boolean} value */
function setEnabled(value) { set('enabled', value ? undefined : false) }                 // enabled === false 才落字段
/** @param {boolean} value */
function setStream(value) { set('stream', value ? undefined : false) }                   // stream === false 才落字段

// 上下文窗口按 K / M 显示（旧版模型卡片同样的写法）。
/** @param {number} [value] */
function formatContext(value) {
    const number = Number(value) || 0
    if (number >= 1000000) return `${number / 1000000}M`
    if (number >= 1000) return `${Math.round(number / 1000)}K`
    return String(number)
}
/** @param {Record<string, any>} model */
const efforts = model => (model.efforts ? Object.keys(model.efforts).length : 0)

// --- 模型行内编辑：一次只展开一张卡片，离开时丢掉草稿 ---
// 展开状态按「下标」记，不按 id：配置里可能有重复 id 的旧条目，用 id 会两张卡一起展开或删错行。
const editing = ref(-1)                                  // 正在编辑的模型下标（-1 = 没有）

/** @param {number} index */
function openEditor(index) { editing.value = index }
function closeEditor() { editing.value = -1 }

// 保存行内编辑：ModelEditor 交回完整条目（含原有 efforts 等后端字段）。
/** @param {ModelEntry} model */
function applyEditor(model) {
    const list = [...models.value]
    list.splice(editing.value, 1, model)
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
// key 每次打开都加一：弹层关掉时组件还挂在 DOM 上，不换实例会留着上一次的草稿。
const addOpen = ref(false)
const addKey = ref(0)

function openAdd() { addKey.value += 1; addOpen.value = true }

/** @param {ModelEntry} model */
function addModel(model) {
    set('models', [...models.value, model])
    addOpen.value = false
}
function remove() { if (confirm(`删除供应商「${props.provider.name}」和它下面的全部模型？`)) emit('remove') }

// 详情切到别的供应商时收起卡片，避免拿着上一家的草稿。
watch(() => props.provider.name, closeEditor)
</script>

<template>
  <div class="provider-form">
    <ui.Tabs v-model="tab" :items="tabs">
      <template #panel="{ item }">
        <!-- 连接页：启用 / 名称 / 地址 / 密钥 / 协议 / 流式，失焦即保存。 -->
        <section v-if="item.value === 'connect'" class="provider-tab" aria-label="供应商连接">
          <ui.List title="连接">
            <ui.Row title="启用此供应商" description="关闭后保留配置，但新对话和切换模型都不会用它">
              <ui.Switch :model-value="enabled" label="启用此供应商" @update:model-value="setEnabled" />
            </ui.Row>
            <ui.Row title="供应商名" description="模型 id 的前缀：供应商名/模型">
              <ui.Field class="provider-control" :model-value="provider.name" label="供应商名" @update:model-value="set('name', $event)" />
            </ui.Row>
            <ui.Row title="请求地址" description="服务给的 API 地址，通常以 /v1 结尾">
              <ui.Field class="provider-control" type="url" :model-value="provider.baseURL" placeholder="https://…/v1" label="请求地址" @update:model-value="set('baseURL', $event)" />
            </ui.Row>
            <ui.Row title="API Key" description="只保存在本机 config.json">
              <ui.Field class="provider-control" type="password" :model-value="provider.apiKey" placeholder="sk-…" label="API Key" @update:model-value="set('apiKey', $event)" />
            </ui.Row>
          </ui.List>

          <ui.List title="请求选项">
            <ui.Row title="接口协议" description="和服务提供的接口一致">
              <ui.Select class="provider-control" :model-value="provider.protocol || 'chat'" :options="PROTOCOLS" label="接口协议" @update:model-value="set('protocol', $event)" />
            </ui.Row>
            <ui.Row title="流式输出" description="回复边生成边显示；关掉后等整段回复回来">
              <ui.Switch :model-value="stream" label="流式输出" @update:model-value="setStream" />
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

          <div v-if="provider.models?.length" class="provider-models__list">
            <!-- key 用下标：配置里允许出现重复 id 的旧条目，用 id 做 key 会让 Vue 复用到错误的行。 -->
            <article v-for="(model, index) in provider.models" :key="index" class="model-card">
              <button type="button" class="model-card__main" :aria-expanded="editing === index" :title="`编辑 ${model.name || model.id}`" @click="editing === index ? closeEditor() : openEditor(index)">
                <span class="model-card__icon"><Icon :icon="AiBrain01Icon" :size="22" /></span>
                <span class="model-card__copy">
                  <span class="model-card__title">{{ model.name || model.id }}</span>
                  <span v-if="model.name && model.name !== model.id" class="model-card__id">{{ model.id }}</span>
                  <span class="model-card__meta">
                    <span>{{ formatContext(model.context) }}</span>
                    <span v-if="model.family">{{ model.family }}</span>
                    <span v-if="efforts(model)">思考强度 {{ efforts(model) }} 档</span>
                    <span v-if="model.textTools || (model.capabilities && !model.capabilities.includes('tools'))">模拟工具</span>
                    <span v-if="model.maxOutput">{{ model.maxOutput }} tokens 上限</span>
                    <span v-if="index === 0" class="model-card__default">默认</span>
                  </span>
                </span>
                <Icon class="model-card__chevron" :class="{ 'is-open': editing === index }" :icon="ArrowDown01Icon" :size="16" />
              </button>

              <!-- 展开区：字段和校验都在 ModelEditor 里，行内编辑和添加弹层共用一份。 -->
              <div v-if="editing === index" class="model-card__editor">
                <ModelEditor :model="model" :used-ids="models.map(entry => entry.id)" :ui="ui" @save="applyEditor" @cancel="closeEditor">
                  <template #leading>
                    <ui.Button variant="standard" icon-only label="上移模型" title="上移" :disabled="index === 0" @click="move(index, -1)"><Icon :icon="ArrowUp01Icon" :size="17" /></ui.Button>
                    <ui.Button variant="standard" icon-only label="下移模型" title="下移" :disabled="index === provider.models.length - 1" @click="move(index, 1)"><Icon :icon="ArrowDown01Icon" :size="17" /></ui.Button>
                    <ui.Button variant="standard" icon-only label="删除模型" title="删除" @click="drop(index)"><Icon :icon="Delete02Icon" :size="17" /></ui.Button>
                  </template>
                </ModelEditor>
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
    <ModelEditor :key="addKey" :model="{}" :used-ids="models.map(entry => entry.id)" :ui="ui" submit-label="添加" @save="addModel" @cancel="addOpen = false">
      <template #leading><span class="model-sheet__hint">模型 ID 是请求里真正发出去的名字；显示名称留空就用 ID。</span></template>
    </ModelEditor>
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

/* 模型卡片：软底圆角卡片，主行可点开编辑，展开区和主行之间一条细线。 */
.model-card { display: grid; min-width: 0; overflow: hidden; border-radius: var(--card-radius, 20px); background: var(--soft); }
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
.model-card__editor { padding: 16px 20px 18px; border-top: .5px solid var(--line); }

.model-sheet__hint { color: var(--faint); font-size: 12px; line-height: 18px; }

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
