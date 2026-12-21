<!--
一个设置项。值读写 values[name]；没填时显示默认值，但不写进文件（留空 = 用默认）。
object 递归画子表单，list 交给 List.vue，custom 换成模组自己的组件。
-->
<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { ensure, type Field, type Option, type Values } from '../schema'
import Fields from './Fields.vue'
import List from './List.vue'

const props = defineProps<{ name: string; field: Field; values: Values; root: Values }>()

const value = computed({
    get: () => props.values[props.name] ?? ('default' in props.field ? props.field.default : undefined),
    set: next => {
        if (next === '' || next === undefined || (typeof next === 'number' && Number.isNaN(next))) {
            delete props.values[props.name]
        } else props.values[props.name] = next
    },
})

// 下拉框的选项可以是函数（比如「当前模型」要从已填的供应商里算），草稿一变就重算。
const options = ref<Option[]>([])
watchEffect(async () => {
    if (props.field.type !== 'select') return
    const source = props.field.options
    options.value = typeof source === 'function' ? await source(props.root) : source
})
</script>

<template>
    <div class="field" :class="`field--${field.type}`">
        <label v-if="field.type !== 'object' && field.type !== 'list'" class="label">
            <span>{{ field.label }}</span>
            <input v-if="field.type === 'string'" v-model="value" type="text" />
            <input v-else-if="field.type === 'secret'" v-model="value" type="password" autocomplete="off" />
            <textarea v-else-if="field.type === 'text'" v-model="value" rows="3" />
            <input
                v-else-if="field.type === 'number'"
                :value="value"
                type="number"
                :min="field.min"
                :max="field.max"
                :step="field.step ?? 'any'"
                @input="value = ($event.target as HTMLInputElement).valueAsNumber"
            />
            <input v-else-if="field.type === 'boolean'" v-model="value" type="checkbox" />
            <select v-else-if="field.type === 'select'" v-model="value">
                <option v-if="value === undefined" :value="undefined" disabled>（未选）</option>
                <option v-for="option in options" :key="option.value" :value="option.value">
                    {{ option.label ?? option.value }}
                </option>
            </select>
            <component :is="field.component" v-else-if="field.type === 'custom'" v-model="value" :root="root" />
        </label>
        <fieldset v-else-if="field.type === 'object'" class="group">
            <legend>{{ field.label }}</legend>
            <Fields :fields="field.fields" :values="ensure(values, name, {})" :root="root" />
        </fieldset>
        <List v-else :field="field" :list="ensure(values, name, [])" :parent="values" :root="root" />
        <small v-if="field.hint" class="hint">{{ field.hint }}</small>
    </div>
</template>

<style scoped>
.label {
    display: grid;
    grid-template-columns: 180px 1fr;
    align-items: center;
    gap: 12px;
}

.field--boolean .label input {
    justify-self: start;
}

input:not([type='checkbox']),
textarea,
select {
    padding: 6px 10px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 8px;
    font: inherit;
    color: var(--kima-on-surface);
    background: var(--kima-surface-container-low);
}

.hint {
    display: block;
    margin-top: 4px;
    margin-left: 192px;
    color: var(--kima-on-surface-variant);
}

.group {
    margin: 0;
    padding: 10px 14px 14px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 12px;
}
</style>
