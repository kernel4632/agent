<!--
一次运行没能走完：最终失败（连同之前的自动重试合成一条，写明重试了几次）、用户停止、或推送断开。
停止不是失败，用中性色。最后一条且没在运行时带“继续”，等于不带输入再发一次。
两个动作钮换成 KimaButton；报错明细的展开不走 KimaCollapsible——它的触发器必须独占一行，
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
const open = ref(false)
const title = computed(() => props.stopped ? '已停止' : `请求失败${props.errors.length > 1 ? `，已自动重试 ${props.errors.length - 1} 次` : ''}`)
const reason = computed(() => props.errors.at(-1)?.content ?? props.text ?? '')
const details = computed(() => props.errors.length ? props.errors.map((error, index) => `${index + 1}. ${error.content}`).join('\n') : reason.value)
</script>

<template>
  <div class="error" :class="{ 'is-stopped': stopped }">
    <div class="error__line">
      <Icon :icon="stopped ? StopCircleIcon : Alert02Icon" :size="16" />
      <span class="error__title">{{ title }}</span>
      <KimaButton v-if="reason" class="error__reason" variant="text" :title="reason" :aria-expanded="open" @click="open = !open">
        <span class="error__reason-text">{{ reason }}</span>
      </KimaButton>
      <KimaButton v-if="last && !Agent.state.running" class="error__continue" variant="filled" title="不带新输入，从这里接着跑" @click="Agent.continue()">
        <Icon :icon="PlayIcon" :size="14" />继续
      </KimaButton>
    </div>
    <pre v-if="open" class="error__detail">{{ details }}</pre>
  </div>
</template>

<style scoped>
.error__line { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 6px 6px 6px 14px; border-radius: 22px; background: color-mix(in srgb, var(--danger) 8%, transparent); color: var(--danger); font-size: 14px; }
.is-stopped .error__line { background: var(--soft); color: var(--muted); }
.error__line > svg { flex: none; }
.error__title { min-width: 0; overflow-wrap: anywhere; font-weight: 500; }
/* 原因占满剩余宽度，文字截断；按钮可展开全文。 */
.error__reason { flex: 1; min-width: 0; padding: 0 10px; justify-content: flex-start; font: inherit; font-size: 13px; color: inherit; border-radius: 8px; }
.error__reason :deep(.kima-button__label) { min-width: 0; }
.error__reason-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.error__continue { flex: none; margin-left: auto; font-size: 13px; font-weight: inherit; }
.error__continue :deep(.kima-button__label) { gap: 4px; }
.error__detail { margin: 8px 0 0; padding: 10px 14px; border-radius: 14px; background: var(--soft); color: var(--muted); font: 12px/1.6 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 640px) {
  .error__line:has(.error__reason) { flex-wrap: wrap; row-gap: 2px; border-radius: 16px; padding-inline-start: 6px; }
  .error__line:has(.error__reason) > svg { margin-inline-start: 8px; }
  .error__line:has(.error__reason) .error__title { flex: 1; }
  .error__reason { order: 1; flex-basis: 100%; }
}
</style>
