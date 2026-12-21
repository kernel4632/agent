<!--
可以重复添加的条目（供应商、模型……）。
新增时选一种模板，按模板默认值复制出一条，条目上记着 template。每条可以展开编辑、删除。
actions 是列表上方的按钮，比如「获取模型列表」；它们直接改 list。
-->
<script setup lang="ts">
import { nextTick, ref, useId } from 'vue'
import { KimaButton } from '@kernel4632/kima'
import '@m3e/web/form-field'
import '@m3e/web/select'
import '@m3e/web/option'
import type { M3eSelectElement } from '@m3e/web/select'
import { create, type Field, type Values } from '../schema'
import Fields from './Fields.vue'

type ListField = Extract<Field, { type: 'list' }>
const props = defineProps<{ field: ListField; list: Values[]; parent: Values; root: Values }>()

const opened = ref<number | null>(null)
const busy = ref('')
const error = ref('')
const keys = Object.keys(props.field.templates)
const picked = ref(keys[0])
const id = useId()
const container = ref<HTMLElement>()

async function add() {
    props.list.push(create(picked.value, props.field.templates[picked.value]))
    opened.value = props.list.length - 1
    await nextTick()
    container
        .value!.querySelector<HTMLElement>('.item__body input, .item__body textarea, .item__body m3e-select')
        ?.focus()
}

async function remove(index: number) {
    props.list.splice(index, 1)
    opened.value = null
    await nextTick()
    container.value!.querySelector<HTMLElement>('.add')?.focus() // 删除焦点所在条目后仍可继续键盘添加。
}

// 认不出的模板（比如手改 config.json 写错了名字）不冒充别的模板，标出来，只给删除。
const templateOf = (item: Values) => props.field.templates[item.template]
const titleOf = (item: Values) => {
    const template = templateOf(item)
    return template ? (template.title?.(item) ?? template.label) : `未知模板：${item.template}`
}

async function run(action: NonNullable<ListField['actions']>[number]) {
    busy.value = action.label
    error.value = ''
    try {
        await action.run({ list: props.list, parent: props.parent, root: props.root })
    } catch (reason) {
        error.value = (reason as Error).message
    } finally {
        busy.value = ''
    }
}
</script>

<template>
    <section ref="container" class="list" :aria-labelledby="`${id}-heading`">
        <header class="head">
            <strong :id="`${id}-heading`"
                >{{ field.label }} <span class="count">{{ list.length }}</span></strong
            >
        </header>
        <div class="actions">
            <KimaButton
                v-for="action in field.actions ?? []"
                :key="action.label"
                variant="outlined"
                :disabled="!!busy"
                :loading="busy === action.label"
                @click="run(action)"
            >
                {{ busy === action.label ? '进行中…' : action.label }}
            </KimaButton>
            <m3e-form-field v-if="keys.length > 1" variant="outlined" class="template" hide-subscript="always">
                <label slot="label" :for="`${id}-template`">模板</label>
                <m3e-select
                    :id="`${id}-template`"
                    :value.prop="picked"
                    @change="picked = ($event.target as M3eSelectElement).value as string"
                >
                    <m3e-option v-for="key in keys" :key="key" :value="key">{{
                        field.templates[key].label
                    }}</m3e-option>
                </m3e-select>
            </m3e-form-field>
            <KimaButton variant="tonal" class="add" @click="add">添加</KimaButton>
        </div>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <p v-if="!list.length" class="empty">还没有{{ field.label }}，点击「添加」开始</p>
        <div v-for="(item, index) in list" :key="index" class="item">
            <div class="item__head">
                <KimaButton
                    variant="text"
                    class="item__title"
                    :disabled="!templateOf(item)"
                    :aria-expanded="opened === index"
                    :aria-controls="`${id}-item-${index}`"
                    @click="opened = opened === index ? null : index"
                >
                    {{ opened === index ? '▾' : '▸' }} {{ titleOf(item) }}
                    <small v-if="keys.length > 1 && templateOf(item)">{{ templateOf(item)!.label }}</small>
                </KimaButton>
                <KimaButton variant="text" danger :aria-label="`删除${titleOf(item)}`" @click="remove(index)"
                    >删除</KimaButton
                >
            </div>
            <div v-if="opened === index && templateOf(item)" :id="`${id}-item-${index}`" class="item__body">
                <Fields :fields="templateOf(item)!.fields" :values="item" :root="root" />
            </div>
        </div>
    </section>
</template>

<style scoped>
.list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

.head {
    display: flex;
    align-items: center;
    gap: 8px;
}

.head strong {
    flex: 1;
    font-size: 16px;
}

.count {
    display: inline-grid;
    place-items: center;
    min-width: 28px;
    margin-left: 6px;
    padding: 2px 8px;
    border-radius: 12px;
    font-size: 12px;
    color: var(--kima-on-secondary-container);
    background: var(--kima-secondary-container);
}

.actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
}

.template {
    flex: 1 1 180px;
    min-width: 0;
    --m3e-outlined-form-field-container-shape: 16px;
}

.item {
    min-width: 0;
    border-radius: 20px;
    background: var(--kima-surface-container);
}

.item__head {
    display: flex;
    gap: 8px;
    padding: 6px;
}

.item__title {
    flex: 1;
    min-width: 0;
    height: auto;
    min-height: 44px;
    justify-content: flex-start;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
}

.item__title small {
    margin-left: 6px;
    color: var(--kima-on-surface-variant);
}

.item__body {
    padding: 20px 16px;
    border-top: 1px solid var(--kima-outline-variant);
}

.empty,
.error {
    margin: 0;
    color: var(--kima-on-surface-variant);
    padding: 20px 16px;
    border-radius: 20px;
    background: var(--kima-surface-container);
    overflow-wrap: anywhere;
}

.error {
    color: var(--kima-error);
}

@media (max-width: 640px) {
    .item__body {
        padding: 16px 10px;
    }
}
</style>
