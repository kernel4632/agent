<!--
对话页在标签栏下面还有一条顶栏：左边是当前会话标题，右边是扩展登记的动作（任务清单，以后的审计），都是 kima 的圆形图标钮。
带 component 的动作在对话右侧打开一块面板；对话区窄于 760px 时（手机）面板改成盖住对话的整屏页，顶上有返回。
宽窄按容器宽度切（container query），不区分触摸和鼠标。
-->
<script setup>
import { computed } from 'vue'
import { ArrowLeft01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { state } from './state.js'
import { Round } from './kima.js'

const props = defineProps({
    shell: { type: Object, required: true },
    original: { type: Object, required: true },
    app: { type: Object, required: true },
})

const Icon = props.app.shared.Components.Icon

/** @type {import('vue').ComputedRef<import('agent-extension').ShellHeaderItem | null>} */
const side = computed(() => state.header.find(item => item.id === state.side && item.component) ?? null)
const title = computed(() => state.tabs.find(item => item.id === state.session)?.title || state.title || '会话')

/** @param {import('agent-extension').ShellHeaderItem} item */
function act(item) {
    if (item.component) props.shell.header.toggle(item.id)
    else item.run?.()
}
</script>

<template>
  <div class="chat">
    <header class="chat__head">
      <h1 class="chat__title" :title="title">{{ title }}</h1>
      <div class="chat__actions">
        <Round
          v-for="item in state.header" :key="item.id" :on="state.side === item.id" :label="item.title || item.label"
          :title="item.title || item.label" :aria-pressed="state.side === item.id" @click="act(item)"
        ><Icon v-if="item.icon" :icon="item.icon" :size="18" /><span v-else>{{ item.label }}</span></Round>
      </div>
    </header>
    <div class="chat__body">
      <div class="chat__main"><component :is="original" /></div>
      <aside v-if="side" class="chat__side" :aria-label="side.title || side.label">
        <header class="chat__side-head">
          <Round class="chat__back" label="返回对话" @click="shell.header.toggle(side.id)">
            <Icon :icon="ArrowLeft01Icon" :size="18" />
          </Round>
          <h2>{{ side.title || side.label }}</h2>
          <Round class="chat__close" label="关闭面板" title="关闭" @click="shell.header.toggle(side.id)">
            <Icon :icon="Cancel01Icon" :size="16" />
          </Round>
        </header>
        <div class="chat__side-body"><component :is="side.component" :app="app" :api="app.api" /></div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.chat { display: flex; flex-direction: column; height: 100%; min-height: 0; container: chat / inline-size; }
.chat__head { display: flex; align-items: center; gap: 12px; min-height: var(--workspace-heading); padding: var(--workspace-padding) var(--workspace-padding) 0; }
.chat__title { flex: 1; min-width: 0; margin: 0; font-size: var(--workspace-title); font-weight: 550; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat__actions { display: flex; gap: 8px; flex: none; }
.chat__body { position: relative; display: flex; flex: 1; min-height: 0; }
.chat__main { display: flex; flex-direction: column; flex: 1; min-width: 0; }
/* 宿主独立运行时占整屏；套壳后由剩余高度决定，不依赖宿主内部类名。 */
.chat__main > :deep(*) { flex: 1; min-height: 0; }
.chat__side { display: flex; flex-direction: column; flex: none; width: 360px; border-inline-start: 1px solid var(--line-soft); background: var(--workspace-background); }
.chat__side-head { display: flex; align-items: center; gap: 8px; height: 52px; padding: 0 12px 0 20px; }
.chat__side-head h2 { flex: 1; margin: 0; font-size: 15px; font-weight: 550; }
.chat__back { display: none; }
.chat__side-body { flex: 1; overflow: auto; padding: 4px 20px 24px; }
@container chat (max-width: 760px) {
  .chat__side { position: absolute; inset: 0; z-index: 40; width: auto; border-inline-start: 0; }
  .chat__side-head { padding: 0 12px 0 8px; }
  .chat__back { display: inline-flex; }
  .chat__close { display: none; }
  .chat__side-body { padding: 4px 16px 24px; }
}
</style>
