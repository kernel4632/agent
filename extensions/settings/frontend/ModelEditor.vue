<!--
单个模型的编辑表单：基础信息、输入能力、模型能力、上下文窗口和高级生成参数。
行内编辑和「添加模型」弹层共用这一份字段与校验，避免两边的保存规则慢慢走散。
调用示例：
  <ModelEditor :model="model" :used-ids="models.map(item => item.id)" :ui="ui" @save="apply" @cancel="close" />
  <ModelEditor :model="{}" :used-ids="[]" :ui="ui" submit-label="添加" @save="add" @cancel="close" />
-->
<script setup>
import { ref } from 'vue'

const props = defineProps({
    model: { type: Object, required: true },
    usedIds: { type: Array, default: () => [] },
    ui: { type: Object, required: true },
    submitLabel: { type: String, default: '保存' },
})
const emit = defineEmits(['save', 'cancel'])
const ui = props.ui

const CONTEXT_PRESETS = [32000, 128000, 200000, 512000, 1000000, 2000000]
const INPUTS = [
    { value: 'image', label: '图像输入' },
    { value: 'audio', label: '音频输入' },
    { value: 'video', label: '视频输入' },
    { value: 'file', label: '文件输入' },
]
const ABILITIES = [
    { value: 'tools', label: '工具调用（原生 tool_calls）' },
    { value: 'reasoning', label: '推理输出' },
    { value: 'reasoning-replay', label: '回传思考（把历史思考发回模型）' },
]

/** @typedef {{ id: string, name: string, family: string, context: number, contextText: string, capabilities: string[], maxOutput: number | '', temperature: number | '', topP: number | '', seed: number | '', bodyText: string }} ModelDraft */

// 上下文窗口按 K / M 显示和解析（旧版 ModelConfigEditor 的同款规则）。
/** @param {number} value */
function formatContext(value) {
    const number = Number(value) || 0
    if (number >= 1000000) return `${number / 1000000}M`
    if (number >= 1000) return `${Math.round(number / 1000)}K`
    return String(number)
}

// 接受 128K、1M、1.5m、1,000,000 和纯数字；解析不出来就返回 null，由调用方决定是否报错。
/** @param {unknown} value */
function parseContext(value) {
    const match = String(value ?? '').trim().toLowerCase().replace(/,/g, '').match(/^(\d+(?:\.\d+)?)\s*([km])?$/)
    if (!match) return null
    const number = Number(match[1]) * (match[2] === 'm' ? 1000000 : match[2] === 'k' ? 1000 : 1)
    return Number.isFinite(number) && number > 0 ? Math.round(number) : null
}

// 老配置没有 capabilities 时，按旧版默认把它当成「文本 + 原生工具」；
// 明确标了 textTools 的才不带 tools，保证打开再保存不会悄悄改变工具模式。
/** @param {Record<string, any>} model */
function initialCapabilities(model) {
    if (Array.isArray(model.capabilities)) return [...model.capabilities]
    return ['text', ...(model.textTools ? [] : ['tools'])]
}

const originalId = String(props.model.id ?? '')
const initialContext = Number(props.model.context) || 128000
/** @type {import('vue').Ref<ModelDraft>} */
const draft = ref({
    id: originalId,
    name: props.model.name ?? '',
    family: props.model.family ?? '',
    context: initialContext,
    contextText: formatContext(initialContext),
    capabilities: initialCapabilities(props.model),
    maxOutput: props.model.maxOutput ?? '',
    temperature: props.model.temperature ?? '',
    topP: props.model.topP ?? '',
    seed: props.model.seed ?? '',
    bodyText: props.model.body && Object.keys(props.model.body).length ? JSON.stringify(props.model.body, null, 2) : '',
})
const error = ref('')

// 清空的可选字段不落配置；有值的才写进去，避免 config.json 里堆一串空键。
/** @param {unknown} value */
const isBlank = value => value === '' || value === null || value === undefined
/** @param {unknown} value */
const numeric = value => isBlank(value) ? undefined : Number(value)

// 高级参数里有内容就默认展开，省得用户不知道它们藏在折叠区里；展开后由用户自己折叠。
const advancedOpen = ref(!isBlank(props.model.maxOutput) || !isBlank(props.model.temperature)
    || !isBlank(props.model.topP) || !isBlank(props.model.seed) || Boolean(draft.value.bodyText.trim()))

/** @param {unknown} value */
function inputContext(value) {
    draft.value.contextText = String(value ?? '')
    const parsed = parseContext(draft.value.contextText)
    if (parsed) draft.value.context = parsed
}

/** @param {number} value */
function chooseContext(value) {
    draft.value.context = value
    draft.value.contextText = formatContext(value)
}

/** @param {string} value @param {boolean} enabled */
function toggleCapability(value, enabled) {
    const current = draft.value.capabilities.filter(item => item !== value)
    draft.value.capabilities = enabled ? [...current, value] : current
}

// 数字框失焦才提交，空字符串表示「不填」；Number('') 是 0，不能直接转。
/** @param {unknown} value */
const numberDraft = value => isBlank(value) ? '' : Number(value)

// 校验并组装模型条目：保留原有 efforts 等后端字段，只覆盖这里编辑的那些。
function submit() {
    error.value = ''
    const id = String(draft.value.id || '').trim()
    if (!id) { error.value = '模型 ID 不能为空'; return }
    if (id !== originalId && props.usedIds.includes(id)) { error.value = '这个模型已经在列表里了'; return }
    const context = parseContext(draft.value.contextText)
    if (!context) { error.value = '上下文窗口需要填写正整数，可以带 K 或 M，例如 128K、1M'; return }

    const maxOutput = numeric(draft.value.maxOutput)
    if (maxOutput !== undefined && (!Number.isInteger(maxOutput) || maxOutput <= 0)) { error.value = '最大输出需要填写正整数'; return }
    const temperature = numeric(draft.value.temperature)
    if (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) { error.value = '温度需要填写 0 到 2 之间的数字'; return }
    const topP = numeric(draft.value.topP)
    if (topP !== undefined && (!Number.isFinite(topP) || topP < 0 || topP > 1)) { error.value = 'Top P 需要填写 0 到 1 之间的数字'; return }
    const seed = numeric(draft.value.seed)
    if (seed !== undefined && (!Number.isInteger(seed) || seed < 0)) { error.value = '随机种子需要填写非负整数'; return }

    let body
    const bodyText = draft.value.bodyText.trim()
    if (bodyText) {
        try {
            body = JSON.parse(bodyText)
            if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not object')
        } catch {
            error.value = '其他请求参数必须是合法的 JSON 对象'
            return
        }
    }

    /** @type {Record<string, any>} */
    const model = { ...props.model, id, context }
    // 文本始终可用；其他能力由勾选决定。
    model.capabilities = ['text', ...draft.value.capabilities.filter(value => value !== 'text')]
    if (draft.value.name.trim()) model.name = draft.value.name.trim()
    else delete model.name
    if (draft.value.family.trim()) model.family = draft.value.family.trim()
    else delete model.family
    if (maxOutput !== undefined) model.maxOutput = maxOutput
    else delete model.maxOutput
    if (temperature !== undefined) model.temperature = temperature
    else delete model.temperature
    if (topP !== undefined) model.topP = topP
    else delete model.topP
    if (seed !== undefined) model.seed = seed
    else delete model.seed
    if (body && Object.keys(body).length) model.body = body
    else delete model.body
    // 能力里的 tools 是唯一的工具模式来源：有 tools 就不写 textTools，没有才标记模拟工具。
    if (model.capabilities.includes('tools')) delete model.textTools
    else model.textTools = true
    emit('save', model)
}
</script>

<template>
  <div class="model-editor">
    <div class="model-editor__grid">
      <label class="model-field">
        <span class="model-field__caption">模型 ID</span>
        <ui.Field :model-value="draft.id" label="模型 ID" placeholder="例如 deepseek-chat" @update:model-value="draft.id = String($event ?? '')" />
      </label>
      <label class="model-field">
        <span class="model-field__caption">显示名称</span>
        <ui.Field :model-value="draft.name" label="显示名称" placeholder="留空则使用模型 ID" @update:model-value="draft.name = String($event ?? '')" />
      </label>
      <label class="model-field">
        <span class="model-field__caption">模型家族</span>
        <ui.Field :model-value="draft.family" label="模型家族" placeholder="例如 deepseek、anthropic，可留空" @update:model-value="draft.family = String($event ?? '')" />
      </label>
      <div class="model-field">
        <span class="model-field__caption">上下文窗口</span>
        <ui.Field :model-value="draft.contextText" label="上下文窗口" placeholder="例如 128K、1M" @update:model-value="inputContext" />
        <div class="model-presets" aria-label="上下文窗口常用档位">
          <button v-for="preset in CONTEXT_PRESETS" :key="preset" type="button" class="model-preset" :class="{ 'is-on': draft.context === preset }" @click="chooseContext(preset)">{{ formatContext(preset) }}</button>
        </div>
      </div>
    </div>

    <fieldset class="model-section">
      <legend>输入能力</legend>
      <div class="model-choices">
        <ui.Checkbox :model-value="true" disabled label="文本（始终开启）" />
        <ui.Checkbox v-for="input in INPUTS" :key="input.value" :model-value="draft.capabilities.includes(input.value)" :label="input.label" @update:model-value="toggleCapability(input.value, $event)" />
      </div>
    </fieldset>

    <fieldset class="model-section">
      <legend>模型能力</legend>
      <div class="model-choices">
        <ui.Checkbox v-for="ability in ABILITIES" :key="ability.value" :model-value="draft.capabilities.includes(ability.value)" :label="ability.label" @update:model-value="toggleCapability(ability.value, $event)" />
      </div>
    </fieldset>

    <details class="model-advanced" :open="advancedOpen">
      <summary>高级生成参数</summary>
      <div class="model-editor__grid">
        <label class="model-field">
          <span class="model-field__caption">最大输出（tokens）</span>
          <ui.Field :model-value="draft.maxOutput" type="number" label="最大输出" placeholder="默认（不限）" @update:model-value="draft.maxOutput = numberDraft($event)" />
        </label>
        <label class="model-field">
          <span class="model-field__caption">温度</span>
          <ui.Field :model-value="draft.temperature" type="number" label="温度" placeholder="默认（服务商决定）" @update:model-value="draft.temperature = numberDraft($event)" />
        </label>
        <label class="model-field">
          <span class="model-field__caption">Top P</span>
          <ui.Field :model-value="draft.topP" type="number" label="Top P" placeholder="默认（服务商决定）" @update:model-value="draft.topP = numberDraft($event)" />
        </label>
        <label class="model-field">
          <span class="model-field__caption">随机种子</span>
          <ui.Field :model-value="draft.seed" type="number" label="随机种子" placeholder="默认" @update:model-value="draft.seed = numberDraft($event)" />
        </label>
      </div>
      <label class="model-field">
        <span class="model-field__caption">其他请求参数（JSON 对象）</span>
        <ui.Textarea class="model-editor__code" :model-value="draft.bodyText" :rows="5" label="其他请求参数" placeholder='{"top_k": 40, "stop": ["..."]}' @update:model-value="draft.bodyText = String($event ?? '')" />
      </label>
    </details>

    <p v-if="error" class="model-editor__error" role="alert">{{ error }}</p>

    <div class="model-editor__actions">
      <slot name="leading" />
      <span class="model-editor__spacer" />
      <ui.Button variant="text" @click="emit('cancel')">取消</ui.Button>
      <ui.Button variant="primary" @click="submit">{{ submitLabel }}</ui.Button>
    </div>
  </div>
</template>

<style scoped>
/* 旧版 ModelConfigEditor：两列字段、分组能力块、折叠的高级参数；窄屏自动铺成一列。 */
.model-editor { display: grid; gap: 18px; }
.model-editor__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.model-field { display: grid; gap: 6px; min-width: 0; }
.model-field__caption { color: var(--muted); font-size: 13px; font-weight: 500; line-height: 20px; }
.model-presets { display: flex; flex-wrap: wrap; gap: 6px; }
.model-preset {
  padding: 3px 10px; border: 0; border-radius: 999px; background: var(--soft-strong); color: var(--muted);
  font: inherit; font-size: 12px; line-height: 20px; cursor: pointer;
}
.model-preset:hover { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
.model-preset.is-on { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
.model-section { display: grid; gap: 10px; margin: 0; padding: 0; border: 0; }
.model-section legend { padding: 0; color: var(--muted); font-size: 13px; font-weight: 500; line-height: 20px; }
.model-choices { display: flex; flex-wrap: wrap; gap: 10px 18px; }
.model-advanced { display: grid; gap: 14px; padding-top: 4px; border-top: .5px solid var(--line); }
.model-advanced summary { color: var(--muted); font-size: 13px; font-weight: 500; line-height: 24px; cursor: pointer; }
.model-advanced[open] summary { margin-bottom: 12px; }
/* JSON 编辑区用等宽字体；kima 的 textarea 会继承 font。 */
.model-editor__code { font-family: var(--mono); font-size: 12.5px; }
.model-editor__error { margin: 0; color: var(--danger); font-size: 13px; }
.model-editor__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.model-editor__spacer { flex: 1; }

@container set (max-width: 560px) {
  .model-editor__grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
