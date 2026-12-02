<!--
壳的根：上面是标签栏，下面是当前页（会话列表、对话、设置，或别人登记的整页）。
权限询问等浮层画在内容区里，不挡住标签。
-->
<script setup>
import { computed } from 'vue'
import { state } from './state.js'
import Bar from './Bar.vue'
import Chat from './Chat.vue'

const props = defineProps({
    shell: { type: Object, required: true },
    original: { type: Object, required: true },
    app: { type: Object, required: true },
})

const page = computed(() => state.pages.find(item => item.id === state.page && !item.parent) ?? null)
</script>

<template>
  <div class="chrome">
    <Bar :shell="shell" :app="app" />
    <div class="chrome__body">
      <Chat v-if="state.page === 'session'" :shell="shell" :original="original" :app="app" />
      <component v-else-if="page" :is="page.component" :app="app" :api="app.api" :shell="shell" />
      <Chat v-else :shell="shell" :original="original" :app="app" />
      <div v-for="item in state.overlays" :key="item.id" class="chrome__overlay">
        <component :is="item.component" :app="app" :api="app.api" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.chrome { display: flex; flex-direction: column; height: 100dvh; background: var(--bg); }
.chrome__body { position: relative; flex: 1; min-height: 0; }
.chrome__overlay { position: absolute; inset: 0; pointer-events: none; }
.chrome__overlay > :deep(*) { pointer-events: auto; }
</style>
