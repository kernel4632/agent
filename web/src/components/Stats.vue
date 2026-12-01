<!--
输入框下面的一行：既是状态也是操作。
左边是当前模型，点开选模型；当前模型支持思考强度时，强度也在这个面板里。
右边把历史里每条 request.usage 加起来成总用量（哪一项从没报过就显示“无”）；上下文占用点开后可以手动压缩。
两个面板都换成 KimaPopover（点外关闭、互斥、Esc 由它接管），面板里的行换成 KimaListItem；
思考强度是分段按钮组，kima 没有分段控件，按钮原子换成 KimaButton；
上下文的圆环和横条换成 KimaProgress（determinate，数值只来自真实的 usage）。
调用示例：<component :is="Components.Stats" />
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { RequestRecord } from '@kernel4632/agent-core'
import Icon from './Icon.vue'
import { KimaBadge, KimaButton, KimaListItem, KimaPopover, KimaProgress } from '@kernel4632/kima'
import { AiBrain01Icon, ArrowDown01Icon, ArrowDown02Icon, ArrowUp02Icon, Database01Icon, Idea01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Agent } from '../Agent'

const modelOpen = ref(false)
const contextOpen = ref(false)
const efforts: Record<string, string> = { minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高' }
const model = computed(() => Agent.state.models.find(item => item.id === Agent.state.model))
const tokens = (value?: number) => value === undefined ? '无' : value >= 1e6 ? `${(value / 1e6).toFixed(1).replace(/\.0$/, '')}M` : value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(value)

const requests = computed(() => Agent.state.history.flatMap(message => 'request' in message && message.role !== 'error' && message.request ? [message.request as RequestRecord] : []))
const total = computed(() => {
  const sum = (key: 'input' | 'output' | 'cacheRead') => requests.value.some(request => request.usage?.[key] !== undefined)
    ? requests.value.reduce((value, request) => value + (request.usage?.[key] ?? 0), 0) : undefined
  return { input: sum('input'), output: sum('output'), cache: sum('cacheRead') }
})
// 当前上下文：最近一次普通请求的输入 + 输出；压缩之后还没有新请求时如实说不知道。
const context = computed(() => {
  const history = Agent.state.history
  const index = history.findLastIndex(message => message.role === 'assistant' || message.role === 'compact')
  const message = history[index]
  const usage = message?.role === 'assistant' ? message.request?.usage : undefined
  const used = usage?.input === undefined ? undefined : usage.input + (usage.output ?? 0)
  const limit = model.value?.context
  return { used, limit, percent: used !== undefined && limit ? Math.min(100, used / limit * 100) : undefined, compacted: message?.role === 'compact' }
})

function choose(id: string) { Agent.configure({ model: id }) }
function compact() { contextOpen.value = false; Agent.compact() }
</script>

<template>
  <div class="stats">
    <KimaPopover v-model:open="modelOpen" class="stats__model" variant="text" placement="top-start" content-label="模型与思考强度">
      <template #trigger>
        <span class="stats__trigger" title="模型与思考强度">
          <Icon :icon="AiBrain01Icon" :size="16" />
          <span>{{ model?.name ?? Agent.state.model }}</span>
          <KimaBadge v-if="Agent.state.effort && model?.efforts" class="stats__effort" variant="neutral" title="思考强度">
            <template #leading><Icon :icon="Idea01Icon" :size="12" /></template>
            {{ efforts[Agent.state.effort] ?? Agent.state.effort }}
          </KimaBadge>
          <Icon :icon="ArrowDown01Icon" :size="14" />
        </span>
      </template>
      <div class="stats__list">
        <KimaListItem v-for="item in Agent.state.models" :key="item.id" :model-value="Agent.state.model" :value="item.id" :label="item.name" selectable @update:model-value="choose">
          <template #trailing><Icon v-if="item.id === Agent.state.model" :icon="Tick02Icon" :size="16" /></template>
        </KimaListItem>
      </div>
      <div v-if="model?.efforts" class="stats__efforts">
        <span class="stats__efforts-label"><Icon :icon="Idea01Icon" :size="14" />思考强度</span>
        <div class="stats__segment">
          <KimaButton v-for="effort in model.efforts" :key="effort" variant="text" :class="{ 'is-on': effort === Agent.state.effort }" @click="Agent.configure({ effort })">{{ efforts[effort] ?? effort }}</KimaButton>
        </div>
      </div>
    </KimaPopover>
    <span class="stats__usage" title="本次对话累计用量">
      <span title="输入 token"><Icon :icon="ArrowUp02Icon" :size="14" />{{ tokens(total.input) }}</span>
      <span title="输出 token"><Icon :icon="ArrowDown02Icon" :size="14" />{{ tokens(total.output) }}</span>
      <span title="缓存命中 token"><Icon :icon="Database01Icon" :size="14" />{{ tokens(total.cache) }}</span>
    </span>
    <KimaPopover v-model:open="contextOpen" class="stats__context" variant="text" placement="top-end" content-label="上下文占用">
      <template #trigger>
        <span class="stats__trigger" title="上下文占用（点开可压缩）">
          <KimaProgress class="stats__ring" mode="circular" :value="context.percent ?? 0"
            :label="`上下文占用${context.percent === undefined ? '：尚无数据' : ` ${Math.round(context.percent)}%`}`" />
          <span>{{ context.percent === undefined ? '无' : `${Math.round(context.percent)}%` }}</span>
        </span>
      </template>
      <p class="stats__row"><span>上下文</span><b>{{ tokens(context.used) }} / {{ tokens(context.limit) }}</b></p>
      <KimaProgress class="stats__bar" :value="context.percent ?? 0" label="上下文占用" />
      <p class="stats__hint">{{ context.compacted ? '刚压缩过，下一次请求后显示新的占用' : '最近一次请求的输入加输出' }}</p>
      <KimaButton class="stats__compact" variant="filled" :disabled="Agent.state.running" @click="compact">压缩上下文</KimaButton>
    </KimaPopover>
  </div>
</template>

<style scoped>
.stats { position: relative; display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 8px 0 10px; font-size: 13px; color: var(--faint); }
/* 两个触发钮：KimaPopover 自带的按钮收成原 32 高的胶囊芯片（文字钮肤）。 */
.stats__model, .stats__context { flex: none; }
.stats__model { margin-left: -10px; }
.stats__context { margin-right: -10px; }
.stats :deep(.kima-button) { min-width: 0; min-height: 32px; height: 32px; padding: 0 10px; font: inherit; font-size: 13px; font-weight: inherit; border-radius: 16px; }
.stats__model :deep(.kima-button) { color: var(--muted); }
.stats__context :deep(.kima-button) { color: var(--faint); }
.stats__trigger { display: inline-flex; align-items: center; gap: 6px; min-width: 0; white-space: nowrap; }
.stats__effort { flex: none; }
/* 用量放不下时整项换到被裁掉的第二行，宁可少显示一项，也不把数字截一半。 */
.stats__usage { display: flex; flex: 1; flex-wrap: wrap; justify-content: flex-end; gap: 0 10px; height: 20px; min-width: 0; margin-left: auto; overflow: hidden; white-space: nowrap; color: var(--faint); font-variant-numeric: tabular-nums; }
.stats__usage > span { display: inline-flex; align-items: center; gap: 3px; }
/* 面板：280 宽、大圆角；左面板是列表（内边距收紧），右面板是数据卡。 */
.stats :deep(.kima-popover__popup) { width: 280px; padding: 6px; border-radius: 18px; }
.stats__context :deep(.kima-popover__popup) { padding: 14px 16px 16px; }
.stats__list { display: flex; flex-direction: column; }
.stats__list :deep(.kima-list-item) { min-height: 44px; padding: 0 12px; font-size: 14.5px; font-weight: inherit; }
.stats__efforts { margin-top: 6px; padding: 10px 12px 8px; border-top: 1px solid var(--line); }
.stats__efforts-label { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; font-size: 12px; color: var(--muted); }
/* 思考强度分段：kima 无分段控件，按钮换成 KimaButton，选中档沿用原“浮起小卡片”的样式。 */
.stats__segment { display: flex; gap: 2px; padding: 3px; border-radius: 12px; background: var(--soft); }
.stats__segment .kima-button { flex: 1; min-width: 0; height: 32px; min-height: 0; padding: 0; border-radius: 9px; font-size: 13px; font-weight: inherit; background: none; color: var(--muted); }
.stats__segment .kima-button:hover:not(:disabled) { background: var(--hover); color: var(--text); }
.stats__segment .kima-button.is-on, .stats__segment .kima-button.is-on:hover:not(:disabled) { background: var(--pane); color: var(--text); box-shadow: 0 1px 3px rgba(0, 0, 0, .08); }
.stats__row { display: flex; justify-content: space-between; margin: 0 0 10px; font-size: 13px; }
.stats__row b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.stats__bar { height: 6px; margin: 0 0 2px; border-radius: 3px; --kima-progress-linear-thickness: 6px; --kima-progress-color: var(--text); --kima-progress-track-color: var(--soft); }
.stats__ring { --kima-progress-circular-flat-diameter: 16px; --kima-progress-circular-thickness: 2.2px; --kima-progress-color: currentColor; --kima-progress-track-color: var(--ghost); }
.stats__hint { margin: 10px 0 14px; font-size: 12px; color: var(--faint); }
.stats__compact { width: 100%; font-size: 13.5px; font-weight: inherit; }
</style>
