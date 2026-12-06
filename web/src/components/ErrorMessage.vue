<!--
一次运行没能走完：最终失败（连同之前的自动重试合成一条，写明重试了几次）、用户停止、或推送断开。
停止不是失败，用中性色。最后一条且没在运行时带“继续”，等于不带输入再发一次。
两个动作钮是 KimaButton；报错明细的展开不走 KimaCollapsible——它的触发器必须独占一行，
而这里的折叠触发只是行内的“原因”文字，结构对不上，保留 v-if 手写。
调用示例：<component :is="Components.ErrorMessage" :errors="errors" :last="true" />
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { KimaButton } from '@kernel4632/kima'
import { Alert02Icon, PlayIcon, StopCircleIcon } from '@hugeicons/core-free-icons'
import type { ErrorMessage } from '@kernel4632/agent-core'
import { Agent } from '../Agent'

const props = defineProps<{ errors: ErrorMessage[]; text?: string; stopped?: boolean; last?: boolean }>()
// 双根组件（行 + 明细两段）：History 的 v-bind="item" 带来的 kind 等字段不落到 DOM，显式关掉。
defineOptions({ inheritAttrs: false })
const open = ref(false)
// 标题：停止说「已停止」；失败带上自动重试次数
const title = computed(() => props.stopped
  ? '已停止'
  : `请求失败${props.errors.length > 1 ? `，已自动重试 ${props.errors.length - 1} 次` : ''}`)
const reason = computed(() => props.errors.at(-1)?.content ?? props.text ?? '')
// 报错明细：每条编号，一次失败就直接给原因
const details = computed(() => props.errors.length
  ? props.errors.map((error, index) => `${index + 1}. ${error.content}`).join('\n')
  : reason.value)
</script>

<template>
  <div class="error__line" :class="{ 'is-stopped': stopped }">
    <Icon :icon="stopped ? StopCircleIcon : Alert02Icon" :size="16" />
    <span class="error__title">{{ title }}</span>
    <KimaButton v-if="reason" class="error__reason" variant="text" :title="reason" :aria-expanded="open" @click="open = !open">
      <span class="error__reason-text">{{ reason }}</span>
    </KimaButton>
    <KimaButton
      v-if="last && !Agent.state.running" class="error__continue" variant="filled"
      title="不带新输入，从这里接着跑" @click="Agent.continue()"
    >
      <Icon :icon="PlayIcon" :size="14" />继续
    </KimaButton>
  </div>
  <pre v-if="open" class="error__detail">{{ details }}</pre>
</template>

<style scoped>
/* 排版走 flex；按钮皮肤归 kima。失败用危险色的淡底，停止用中性色。 */
.error__line {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 6px 6px 14px;
  border-radius: 22px;
  background: color-mix(in srgb, var(--danger) 8%, transparent);
  color: var(--danger);
  font-size: 14px;
}

.error__line.is-stopped {
  background: var(--soft);
  color: var(--muted);
}

.error__title {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 500;
}

/* 原因占满剩余宽度，文字截断；按钮可展开全文。 */
.error__reason {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  font-size: 13px;
  color: inherit;
}

.error__reason-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.error__continue {
  flex: none;
  margin-left: auto;
}

.error__detail {
  margin: 8px 0 0;
  padding: 10px 14px;
  border-radius: 14px;
  background: var(--soft);
  color: var(--muted);
  font: 12px/1.6 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 640px) {
  .error__line:has(.error__reason) {
    flex-wrap: wrap;
    row-gap: 2px;
    border-radius: 16px;
    padding-inline-start: 6px;
  }

  .error__reason {
    order: 1;
    flex-basis: 100%;
  }
}
</style>
