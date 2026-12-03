<!--
输入框下面的一行：既是状态也是操作。
左边用普通下拉选模型；当前模型有思考强度档位时，旁边再显示一个下拉。
右边把历史里每条 request.usage 加起来成总用量（哪一项从没报过就显示“无”）；上下文占用点开后可以手动压缩。
上下文面板有进度和压缩操作，继续用 KimaPopover。
上下文的圆环和横条换成 KimaProgress（determinate，数值只来自真实的 usage）。
调用示例：<component :is="Components.Stats" />
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { RequestRecord } from '@kernel4632/agent-core'
import Icon from './Icon.vue'
import { KimaButton, KimaPopover, KimaProgress, KimaSelect } from '@kernel4632/kima'
import { ArrowDown02Icon, ArrowUp02Icon, Database01Icon } from '@hugeicons/core-free-icons'
import { Agent } from '../Agent'

const contextOpen = ref(false)
const efforts: Record<string, string> = { minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高' }
const model = computed(() => Agent.state.models.find(item => item.id === Agent.state.model))
// 同一模型可能重复登记。保留第一项，与后端按 id 取配置的顺序一致。
const models = computed(() => {
  const seen = new Set<string>()
  const options = []
  for (const item of Agent.state.models) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    options.push({ value: item.id, label: item.name })
  }
  return options
})
const effortOptions = computed(() => (model.value?.efforts ?? []).map(value => ({
  value,
  label: efforts[value] ?? value,
})))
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

function compact() { contextOpen.value = false; Agent.compact() }
</script>

<template>
  <div class="stats">
    <div class="stats__choices">
      <KimaSelect class="stats__model" label="模型" :title="model?.name ?? Agent.state.model"
        :placeholder="Agent.state.model || '选择模型'" :disabled="!models.length"
        :items="models" :model-value="Agent.state.model" @update:model-value="Agent.configure({ model: $event })" />
      <KimaSelect v-if="effortOptions.length" class="stats__effort" label="思考强度" placeholder="思考强度"
        :items="effortOptions" :model-value="Agent.state.effort" @update:model-value="Agent.configure({ effort: $event })" />
    </div>
    <div class="stats__counts">
      <span class="stats__usage" title="本次对话累计用量">
        <span title="输入 token"><Icon :icon="ArrowUp02Icon" :size="14" />{{ tokens(total.input) }}</span>
        <span title="输出 token"><Icon :icon="ArrowDown02Icon" :size="14" />{{ tokens(total.output) }}</span>
        <span title="缓存命中 token"><Icon :icon="Database01Icon" :size="14" />{{ tokens(total.cache) }}</span>
      </span>
      <KimaPopover v-model:open="contextOpen" class="stats__context" variant="text" placement="top-end" content-label="上下文占用">
        <template #trigger>
          <span class="stats__trigger" title="上下文占用（点开可压缩）">
            <KimaProgress class="stats__ring" mode="circular" :value="context.percent ?? 0" aria-hidden="true" />
            <span :aria-label="context.percent === undefined ? '上下文占用：尚无数据' : `上下文占用 ${Math.round(context.percent)}%`">{{ context.percent === undefined ? '无' : `${Math.round(context.percent)}%` }}</span>
          </span>
        </template>
        <p class="stats__row"><span>上下文</span><b>{{ tokens(context.used) }} / {{ tokens(context.limit) }}</b></p>
        <KimaProgress class="stats__bar" :value="context.percent ?? 0" label="上下文占用" />
        <p class="stats__hint">{{ context.compacted ? '刚压缩过，下一次请求后显示新的占用' : '最近一次请求的输入加输出' }}</p>
        <KimaButton class="stats__compact" variant="filled" :disabled="Agent.state.running" @click="compact">压缩上下文</KimaButton>
      </KimaPopover>
    </div>
  </div>
</template>

<style scoped>
.stats { display: flex; flex-wrap: wrap; align-items: center; column-gap: 12px; margin-block-start: var(--kima-space-2); font-size: 13px; color: var(--faint); }
.stats__context { flex: none; }
/* 下拉按内容收宽，空间不足时只让模型名收缩，思考强度仍可点。 */
.stats__choices {
  display: flex;
  align-items: center;
  gap: var(--kima-space-2);
  min-width: 0;
  max-width: 100%;
  /* 这是聊天底栏，不是设置表单：用 Kima 的紧凑控件高度和内边距。 */
  --kima-field-height: var(--kima-control-height-lg);
  --kima-field-padding: var(--kima-space-3);
  /* 与正文输入框一样用底色区分，不给胶囊再画一圈线。 */
  --kima-radius-input: var(--kima-radius-full);
  --kima-color-input-border: transparent;
}
.stats__choices > * { width: auto; }
.stats__choices :deep(.kima-select__control) { box-shadow: none; }
.stats__choices :deep(.kima-select__control:not(:hover)) { background: var(--soft); }
.stats__choices :deep(.kima-select--open .kima-select__control) { background: var(--soft-strong); }
.stats__effort { flex: none; }
.stats__context :deep(button[aria-haspopup="dialog"]) { padding: 0 10px; font: inherit; color: var(--faint); }
.stats__trigger { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
/* 累计数据和上下文一起靠右，空间不足时一起换行，三个数字都不会被裁掉。 */
.stats__counts { display: flex; align-items: center; column-gap: 12px; margin-inline-start: auto; }
.stats__usage { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0 10px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.stats__usage > span { display: inline-flex; align-items: center; gap: 3px; }
.stats__row { display: flex; justify-content: space-between; margin: 0 0 10px; font-size: 13px; }
.stats__row b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.stats__bar { margin: 0 0 2px; --kima-progress-linear-thickness: 6px; --kima-progress-color: var(--text); --kima-progress-track-color: var(--soft); }
.stats__ring { --kima-progress-circular-flat-diameter: 16px; --kima-progress-circular-thickness: 2.2px; --kima-progress-color: currentColor; --kima-progress-track-color: var(--ghost); }
.stats__hint { margin: 10px 0 14px; font-size: 12px; color: var(--faint); }
.stats__compact { width: 100%; font-size: 13.5px; font-weight: inherit; }
</style>
