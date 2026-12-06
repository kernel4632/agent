<!--
输入框下面的一行：左边模型与思考强度，右边累计用量和上下文占用。
两个弹出全走 KimaPopover（触发钮就是它的 KimaButton，弹层它自己管）；
模型和思考强度是弹层里的两组 KimaRadioGroup（选中态它自己画），上下文弹层里放占用和压缩钮。
样式只有 flex 排版，颜色全在 theme.css。

调用示例：<component :is="Components.Stats" />
-->
<script setup lang="ts">
import { computed } from 'vue'
import type { RequestRecord } from '@kernel4632/agent-core'
import Icon from './Icon.vue'
import { KimaButton, KimaPopover, KimaProgress, KimaRadioGroup } from '@kernel4632/kima'
import { ArrowDown02Icon, ArrowUp02Icon, Database01Icon, Idea01Icon } from '@hugeicons/core-free-icons'
import { Agent } from '../Agent'
import { tokens } from '../format'

const efforts: Record<string, string> = { minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高' }   // 档位 id → 显示名
const model = computed(() => Agent.state.models.find(item => item.id === Agent.state.model))                      // 当前模型的卡片
// 面板候选按 id 去重：同一模型可能登记两次（实测快照出现过两条同 id 的 rwkv-test）。
// 停用的供应商不进候选，但当前模型要留着，否则名字显示不出来。
const models = computed(() => {
  const seen = new Set<string>()
  return Agent.state.models.filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return !item.off || item.id === Agent.state.model
  })
})
// RadioGroup 要的 { value, label } 表
const options = computed(() => models.value.map(item => ({ value: item.id, label: item.name })))
const effortOptions = computed(() => (model.value?.efforts ?? [])
  .map(effort => ({ value: effort, label: efforts[effort] ?? effort })))

// 本次对话累计用量：把历史里每次请求的用量各自求和；一个都没报就显示「无」。
const requests = computed(() => Agent.state.history.flatMap(message =>
  'request' in message && message.role !== 'error' && message.request ? [message.request as RequestRecord] : []))
const total = computed(() => {
  const sum = (key: 'input' | 'output' | 'cacheRead') =>
    requests.value.some(request => request.usage?.[key] !== undefined)
      ? requests.value.reduce((value, request) => value + (request.usage?.[key] ?? 0), 0)
      : undefined
  return { input: sum('input'), output: sum('output'), cache: sum('cacheRead') }
})
// 当前上下文占用：最近一次普通请求的输入 + 输出；刚压缩过还没有新请求时如实说不知道。
const context = computed(() => {
  const history = Agent.state.history
  const last = history[history.length - 1]
  const message = last?.role === 'compact'
    ? last
    : history.findLast(message => message.role === 'assistant')
  const usage = message?.role === 'assistant' ? message.request?.usage : undefined
  const used = usage?.input === undefined ? undefined : usage.input + (usage.output ?? 0)
  const limit = model.value?.context
  return {
    used, limit,
    percent: used !== undefined && limit ? Math.min(100, used / limit * 100) : undefined,
    compacted: message?.role === 'compact',
  }
})
</script>

<template>
  <div class="stats">
    <!-- 模型与思考强度：弹层里两组单选，选完热更新到会话。 -->
    <KimaPopover label="模型与思考强度" content-label="模型与思考强度" placement="top-start">
      <template #trigger>
        <span>{{ model?.name ?? Agent.state.model }}</span>
        <Icon v-if="Agent.state.effort && model?.efforts" :icon="Idea01Icon" :size="12" />
        <span v-if="Agent.state.effort && model?.efforts">{{ efforts[Agent.state.effort] ?? Agent.state.effort }}</span>
      </template>
      <KimaRadioGroup
        :model-value="Agent.state.model" :options="options" label="模型"
        @update:model-value="Agent.configure({ model: String($event) })"
      />
      <KimaRadioGroup
        v-if="effortOptions.length" :model-value="Agent.state.effort" :options="effortOptions"
        label="思考强度" @update:model-value="Agent.configure({ effort: String($event) })"
      />
    </KimaPopover>

    <!-- 累计用量：纯展示，不弹任何东西。 -->
    <span class="stats__usage">
      <span title="输入 token"><Icon :icon="ArrowUp02Icon" :size="14" />{{ tokens(total.input) }}</span>
      <span title="输出 token"><Icon :icon="ArrowDown02Icon" :size="14" />{{ tokens(total.output) }}</span>
      <span title="缓存命中 token"><Icon :icon="Database01Icon" :size="14" />{{ tokens(total.cache) }}</span>
    </span>

    <!-- 上下文占用：弹层里放占用详情和压缩钮。 -->
    <KimaPopover label="上下文占用" content-label="上下文占用详情" placement="top-end">
      <template #trigger>
        <span>{{ context.percent === undefined ? '无' : `${Math.round(context.percent)}%` }}</span>
      </template>
      <p class="stats__row"><span>上下文</span><b>{{ tokens(context.used) }} / {{ tokens(context.limit) }}</b></p>
      <KimaProgress :value="context.percent ?? 0" label="上下文占用" />
      <p class="stats__hint">{{ context.compacted ? '刚压缩过，下一次请求后显示新的占用' : '最近一次请求的输入加输出' }}</p>
      <KimaButton variant="filled" :disabled="Agent.state.running" @click="Agent.compact()">压缩上下文</KimaButton>
    </KimaPopover>
  </div>
</template>

<style scoped>
/* 排版只有这些；胶囊触发、弹层、单选皮肤全走 kima，颜色全在 theme.css。 */
.stats {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  color: var(--faint);
}

.stats__usage {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 0 10px;
  margin-left: auto;
}

.stats__usage > span {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.stats__row {
  display: flex;
  justify-content: space-between;
  margin: 0;
  font-size: 13px;
}

.stats__row b {
  font-weight: 500;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.stats__hint {
  margin: 10px 0 14px;
  font-size: 12px;
  color: var(--faint);
}
</style>
