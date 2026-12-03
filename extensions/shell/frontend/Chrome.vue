<!--
壳的根：标签栏下只有一块工作区，切换会话列表、对话和设置时保留同一外框。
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
.chrome {
  /* 各页共用这一套底色、内边距和页头高度，只决定自己的内容怎么排。 */
  /* 暗色下输入框比页面深；工作区只轻微提亮，不借用输入框底色。 */
  --workspace-background: color-mix(in srgb, var(--bg) 75%, var(--pane));
  --workspace-padding: var(--kima-space-6);
  --workspace-heading: var(--kima-control-height-xl);
  --workspace-title: 1.25rem;
  display: flex;
  flex-direction: column;
  height: 100dvh;
  background: var(--bg);
}
.chrome__body {
  position: relative;
  flex: 1;
  min-height: 0;
  margin: var(--kima-space-2);
  border-radius: var(--kima-radius-panel);
  background: var(--workspace-background);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  overflow: clip;
}
.chrome__overlay { position: absolute; inset: 0; pointer-events: none; }
.chrome__overlay > :deep(*) { pointer-events: auto; }
@media (max-width: 700px) {
  .chrome { --workspace-padding: var(--kima-space-3); }
}
</style>
