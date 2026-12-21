<!--
按设置项说明画一组表单。values 是这组值所在的对象（直接改它），root 是整份草稿（给下拉框算选项用）。
-->
<script setup lang="ts">
import { computed } from 'vue'
import type { Field as FieldType, Fields, Values } from '../schema'
import Field from './Field.vue'

const props = defineProps<{ fields: Fields; values: Values; root: Values }>()
const entries = computed(() =>
    Object.entries(props.fields).filter((entry): entry is [string, FieldType] => entry[1] !== undefined),
)
</script>

<template>
    <div class="fields">
        <Field v-for="[name, field] in entries" :key="name" :name="name" :field="field" :values="values" :root="root" />
    </div>
</template>

<style scoped>
.fields {
    display: flex;
    flex-direction: column;
    gap: 24px;
    min-width: 0;
}
</style>
