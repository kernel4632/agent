<!--
按设置项说明画一组表单。values 是这组值所在的对象（直接改它），root 是整份草稿（给下拉框算选项用）。
-->
<script setup lang="ts">
import type { Fields, Values } from '../schema'
import Field from './Field.vue'

defineProps<{ fields: Fields, values: Values, root: Values }>()
</script>

<template>
  <div class="fields">
    <Field v-for="(field, name) in fields" :key="name" :name="String(name)" :field="field" :values="values" :root="root" />
  </div>
</template>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
</style>
