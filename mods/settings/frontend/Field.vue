<!--
一个设置项。值读写 values[name]；没填时显示默认值，但不写进文件（留空 = 用默认）。
object 递归画子表单，list 交给 List.vue，custom 换成模组自己的组件。
-->
<script setup lang="ts">
import { computed, ref, useId, watchEffect } from 'vue'
import { KimaChoice, KimaInput } from '@kernel4632/kima'
import '@m3e/web/form-field'
import '@m3e/web/select'
import '@m3e/web/option'
import type { M3eSelectElement } from '@m3e/web/select'
import { ensure, type Field, type Option, type Values } from '../schema'
import Fields from './Fields.vue'
import List from './List.vue'

const props = defineProps<{ name: string; field: Field; values: Values; root: Values }>()
const id = useId() // 递归表单也使用独立标签与说明，避免同名字段关联到别的条目。

const value = computed({
    get: () =>
        props.values[props.name] === undefined && 'default' in props.field
            ? props.field.default
            : props.values[props.name],
    set: next => {
        if (next === '' || next === undefined || (typeof next === 'number' && Number.isNaN(next))) {
            delete props.values[props.name]
        } else props.values[props.name] = next
    },
})

// 下拉框的选项可以是函数（比如「当前模型」要从已填的供应商里算），草稿一变就重算。
const options = ref<Option[]>([])
watchEffect(async onCleanup => {
    if (props.field.type !== 'select') return
    let active = true
    onCleanup(() => {
        active = false
    }) // 草稿改变时，旧请求不能覆盖新的选项。
    const source = props.field.options
    const next = typeof source === 'function' ? await source(props.root) : source
    if (active) options.value = next
})
</script>

<template>
    <div class="field" :class="`field--${field.type}`">
        <KimaChoice v-if="field.type === 'boolean'" v-model="value" type="switch" class="boolean">
            <span class="label-text">{{ field.label }}</span>
            <small v-if="field.hint" class="boolean-hint">{{ field.hint }}</small>
        </KimaChoice>
        <m3e-form-field v-else-if="field.type === 'select'" variant="outlined" class="control" hide-subscript="never">
            <label slot="label" :for="id">{{ field.label }}</label>
            <m3e-select
                :id="id"
                :value.prop="value ?? null"
                no-data-label="暂无可选项"
                @change="value = ($event.target as M3eSelectElement).value"
            >
                <m3e-option v-for="option in options" :key="option.value" :value="option.value">
                    {{ option.label ?? option.value }}
                </m3e-option>
            </m3e-select>
            <span v-if="field.hint" slot="hint">{{ field.hint }}</span>
        </m3e-form-field>
        <m3e-form-field v-else-if="field.type === 'number'" variant="outlined" class="control" hide-subscript="never">
            <label slot="label" :for="id">{{ field.label }}</label>
            <input
                :id="id"
                :value="value"
                type="number"
                :min="field.min"
                :max="field.max"
                :step="field.step ?? 'any'"
                @input="value = ($event.target as HTMLInputElement).valueAsNumber"
            />
            <span v-if="field.hint" slot="hint">{{ field.hint }}</span>
        </m3e-form-field>
        <label v-else-if="field.type !== 'object' && field.type !== 'list'" class="label">
            <span class="label-text">{{ field.label }}</span>
            <KimaInput
                v-if="field.type === 'string' || field.type === 'secret' || field.type === 'text'"
                v-model="value"
                :type="field.type === 'secret' ? 'password' : 'text'"
                :multiline="field.type === 'text'"
                :rows="4"
                :radius="16"
                focus-ring
                :autocomplete="field.type === 'secret' ? 'off' : undefined"
                :described-by="field.hint ? `${id}-hint` : undefined"
            />
            <component :is="field.component" v-else-if="field.type === 'custom'" v-model="value" :root="root" />
            <small v-if="field.hint" :id="`${id}-hint`" class="hint">{{ field.hint }}</small>
        </label>
        <fieldset v-else-if="field.type === 'object'" class="group">
            <legend>{{ field.label }}</legend>
            <Fields :fields="field.fields" :values="ensure(values, name, {})" :root="root" />
        </fieldset>
        <List v-else :field="field" :list="ensure(values, name, [])" :parent="values" :root="root" />
        <small v-if="field.hint && (field.type === 'object' || field.type === 'list')" class="hint">{{
            field.hint
        }}</small>
    </div>
</template>

<style scoped>
.field,
.control {
    min-width: 0;
    width: 100%;
    --m3e-outlined-form-field-container-shape: 16px;
}

.label {
    display: grid;
    gap: 8px;
    min-width: 0;
}

.label-text {
    font-weight: 500;
    line-height: 1.5;
}

.label :deep(.kima-input) {
    min-width: 0;
    width: 100%;
    min-height: 48px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 16px;
    background: var(--kima-surface-container-high);
}

.label :deep(.kima-input:focus-within) {
    border-color: var(--kima-primary);
}

.label :deep(.kima-input__field) {
    color: var(--kima-on-surface);
    caret-color: var(--kima-primary);
}

.label :deep(.kima-input__field::placeholder) {
    color: var(--kima-on-surface-variant);
}

.boolean {
    min-height: 48px;
    width: 100%;
}

.boolean :deep(.kima-choice__label) {
    min-width: 0;
    white-space: normal;
}

.boolean-hint {
    display: block;
    margin-top: 4px;
    font-weight: 400;
    color: var(--kima-on-surface-variant);
}

.hint {
    display: block;
    line-height: 1.6;
    overflow-wrap: anywhere;
    color: var(--kima-on-surface-variant);
}

.group {
    margin: 0;
    min-width: 0;
    padding: 16px;
    border: 0;
    border-radius: 24px;
    background: var(--kima-surface-container);
}

.group legend {
    padding: 0 8px;
    font-weight: 600;
    color: var(--kima-primary);
}

@media (max-width: 640px) {
    .group {
        padding: 16px 12px;
        border-radius: 20px;
    }
}
</style>
