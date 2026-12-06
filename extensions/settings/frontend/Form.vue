<!--
数据驱动的设置表：后端扩展用 ctx.use('settings').add({ id, title, fields }) 登记字段，这里按 type 画成设置行。
select / boolean / number / password / text 都是一行（标题在左、控件在右）；textarea / json 是上下排的宽行，失焦时再解析。
「模型」页照旧前端 ModelSettings.vue 的结构分成两组：默认模型（models.chat）和哪件事用哪个模型（其余任务）；
旧版还有「请求重试」，后端配置里没有 retry，这一组不搬（见 REPORT）。
ids 只显示其中几张表（例如「模型」页只要 models）。
调用示例：<Form :api="app.api" :ui="ui" :ids="['models']" />
-->
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'

const props = defineProps({
    api: { type: Object, required: true },
    ui: { type: Object, required: true },
    ids: { type: Array, default: undefined },
})
const ui = props.ui
/** @typedef {{ id: string, title: string, note?: string, fields?: Array<{ key: string, type?: string, label?: string, description?: string, rows?: number, options?: Array<{ value: string, label: string }> }> }} FormEntry */
/** @type {import('vue').Ref<Array<FormEntry>>} */
const forms = ref([])
const values = reactive({})
const error = ref('')

/** @param {string} key */
function take(key) { return key.split('.').reduce((/** @type {Record<string, any>} */ cursor, part) => cursor?.[part], values) }

async function load() {
    forms.value = await props.api.op('settings.forms')
    Object.assign(values, await props.api.op('settings.get'))
}

/** @param {string} key @param {unknown} value */
async function change(key, value) {
    error.value = ''
    try { Object.assign(values, await props.api.op('settings.set', { key, value })) }
    catch (item) { error.value = item instanceof Error ? item.message : String(item) }
}

/** @param {string} key @param {string} text */
function parse(key, text) {
    try { change(key, JSON.parse(text)) } catch (item) { error.value = `JSON 写得不完整：${item instanceof Error ? item.message : item}` }
}

/** @param {{ type?: string }} field */
const wide = field => field.type === 'textarea' || field.type === 'json'

// 模型页分两组（旧版 ModelSettings 的「默认模型」和「哪件事用哪个模型」）：
// 第一行固定是对话模型，其余任务（现在是压缩）放进第二组；其他表单仍按后端登记的一个表单一张卡片渲染，
// 只在同页有多张表单时才显示表单名（和旧版 Form 的行为一致，单张时由页面大标题负责）。
/** @param {FormEntry} form @param {boolean} titled */
function groups(form, titled) {
    if (form.id !== 'models') return [{ title: titled ? form.title : '', note: form.note, fields: form.fields ?? [] }]
    const fields = form.fields ?? []
    const chat = fields.filter(field => field.key === 'models.chat')
    const tasks = fields.filter(field => field.key !== 'models.chat')
    return [
        { title: '默认模型', note: form.note, fields: chat },
        { title: '哪件事用哪个模型', note: '', fields: tasks },
    ].filter(group => group.fields.length)
}

const shown = computed(() => props.ids && props.ids.length ? forms.value.filter(/** @param {FormEntry} item */ item => props.ids && props.ids.includes(item.id)) : forms.value)
// 模型页没有可选项时给一句引导，和旧版 ModelSettings 底部的提示一致。
const noModels = computed(() => {
    const chat = (forms.value.find(item => item.id === 'models')?.fields ?? []).find(field => field.key === 'models.chat')
    return !chat || (chat.options?.length ?? 0) <= 1
})

onMounted(load)
</script>

<template>
  <div class="form">
    <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
    <template v-for="form in shown" :key="form.id">
      <ui.List v-for="(group, index) in groups(form, shown.length > 1)" :key="index" :title="group.title" :note="group.note">
        <ui.Row v-for="field in group.fields" :key="field.key" :title="field.label" :description="field.description" :wide="wide(field)">
          <ui.Select v-if="field.type === 'select'" :model-value="take(field.key) ?? ''" :options="field.options" :label="field.label" @update:model-value="change(field.key, $event)" />
          <ui.Switch v-else-if="field.type === 'boolean'" :model-value="Boolean(take(field.key))" :label="field.label" @update:model-value="change(field.key, $event)" />
          <ui.Field v-else-if="field.type === 'number' || field.type === 'password'" :type="field.type" :model-value="take(field.key)" :label="field.label" @update:model-value="change(field.key, $event)" />
          <ui.Textarea
            v-else-if="field.type === 'textarea'"
            :model-value="String(take(field.key) ?? '')" :rows="field.rows ?? 4" :label="field.label" @update:model-value="change(field.key, $event)"
          />
          <ui.Textarea
            v-else-if="field.type === 'json'" class="form__code"
            :model-value="JSON.stringify(take(field.key) ?? null, null, 2)" :rows="8" :label="field.label" @update:model-value="parse(field.key, $event)"
          />
          <ui.Field v-else :model-value="take(field.key)" :label="field.label" @update:model-value="change(field.key, $event)" />
        </ui.Row>
      </ui.List>
    </template>
    <p v-if="noModels && shown.some(/** @param {FormEntry} item */ item => item.id === 'models')" class="form__empty">
      还没有可用模型。先在「模型供应商」里添加一个供应商和模型。
    </p>
  </div>
</template>

<style scoped>
/* JSON 编辑区的等宽字体：挂在组件根上，内部 textarea font: inherit 会接住。 */
.form__code { font-family: var(--mono); font-size: 12.5px; }
/* 旧版 ModelSettings 的空态提示：一行柔和的小字，不占卡片。 */
.form__empty { margin: 0; padding: 0 4px; color: var(--muted); font-size: 13px; line-height: 20px; }
</style>
