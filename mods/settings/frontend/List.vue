<!--
可以重复添加的条目（供应商、模型……）。
新增时选一种模板，按模板默认值复制出一条，条目上记着 template。每条可以展开编辑、删除。
actions 是列表上方的按钮，比如「获取模型列表」；它们直接改 list。
-->
<script setup lang="ts">
import { ref } from 'vue'
import { create, type Field, type Values } from '../schema'
import Fields from './Fields.vue'

type ListField = Extract<Field, { type: 'list' }>
const props = defineProps<{ field: ListField; list: Values[]; parent: Values; root: Values }>()

const opened = ref<number | null>(null)
const busy = ref('')
const error = ref('')
const keys = Object.keys(props.field.templates)
const picked = ref(keys[0])

function add() {
    props.list.push(create(picked.value, props.field.templates[picked.value]))
    opened.value = props.list.length - 1
}

function remove(index: number) {
    props.list.splice(index, 1)
    opened.value = null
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
    <section class="list">
        <header class="head">
            <strong>{{ field.label }}</strong>
            <button
                v-for="action in field.actions ?? []"
                :key="action.label"
                type="button"
                :disabled="!!busy"
                @click="run(action)"
            >
                {{ busy === action.label ? '进行中…' : action.label }}
            </button>
            <select v-if="keys.length > 1" v-model="picked" aria-label="模板">
                <option v-for="key in keys" :key="key" :value="key">{{ field.templates[key].label }}</option>
            </select>
            <button type="button" @click="add">添加</button>
        </header>
        <p v-if="error" class="error">{{ error }}</p>
        <p v-if="!list.length" class="empty">还没有，点「添加」</p>
        <div v-for="(item, index) in list" :key="index" class="item">
            <div class="item__head">
                <button
                    type="button"
                    class="item__title"
                    :disabled="!templateOf(item)"
                    @click="opened = opened === index ? null : index"
                >
                    {{ opened === index ? '▾' : '▸' }} {{ titleOf(item) }}
                    <small v-if="keys.length > 1 && templateOf(item)">{{ templateOf(item)!.label }}</small>
                </button>
                <button type="button" @click="remove(index)">删除</button>
            </div>
            <div v-if="opened === index && templateOf(item)" class="item__body">
                <Fields :fields="templateOf(item)!.fields" :values="item" :root="root" />
            </div>
        </div>
    </section>
</template>

<style scoped>
.list {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.head {
    display: flex;
    align-items: center;
    gap: 8px;
}

.head strong {
    flex: 1;
}

button,
select {
    padding: 4px 10px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 8px;
    font: inherit;
    color: var(--kima-on-surface);
    background: var(--kima-surface-container);
    cursor: pointer;
}

.item {
    border: 1px solid var(--kima-outline-variant);
    border-radius: 12px;
    background: var(--kima-surface-container-low);
}

.item__head {
    display: flex;
    gap: 8px;
    padding: 6px;
}

.item__title {
    flex: 1;
    border: 0;
    text-align: left;
}

.item__title small {
    margin-left: 6px;
    color: var(--kima-on-surface-variant);
}

.item__body {
    padding: 8px 14px 14px;
    border-top: 1px solid var(--kima-outline-variant);
}

.empty,
.error {
    margin: 0;
    color: var(--kima-on-surface-variant);
}

.error {
    color: var(--kima-error);
}
</style>
