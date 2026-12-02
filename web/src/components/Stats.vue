<!--
输入框下面的一行：既是状态也是操作。
左边是当前模型，点开选模型；当前模型支持思考强度时，强度也在这个面板里。
右边把历史里每条 request.usage 加起来成总用量（哪一项从没报过就显示“无”）；上下文占用点开后可以手动压缩。
两个面板都换成 KimaPopover（点外关闭、互斥、Esc 由它接管），弹层的宽度随视口自适应、内边距走库默认；
面板里的行换成 KimaListItem；思考强度是分段按钮组，kima 没有分段控件，按钮原子换成 KimaButton；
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
// 面板候选按 id 去重：供应商配置里同一模型可能登记两次（实测快照里就出现两条同 id 的 rwkv-test），
// 画两行一样的没意义，还会撞 v-for 的 key。
const models = computed(() => {
  const seen = new Set<string>()
  return Agent.state.models.filter(item => seen.has(item.id) ? false : (seen.add(item.id), true))
})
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
          <span class="stats__name" :title="model?.name ?? Agent.state.model">{{ model?.name ?? Agent.state.model }}</span>
          <KimaBadge v-if="Agent.state.effort && model?.efforts" class="stats__effort" variant="neutral" title="思考强度">
            <template #leading><Icon :icon="Idea01Icon" :size="12" /></template>
            {{ efforts[Agent.state.effort] ?? Agent.state.effort }}
          </KimaBadge>
          <Icon :icon="ArrowDown01Icon" :size="14" />
        </span>
      </template>
      <KimaListItem v-for="item in models" :key="item.id" :model-value="Agent.state.model" :value="item.id" :label="item.name" selectable @update:model-value="choose">
        <template #trailing><Icon v-if="item.id === Agent.state.model" :icon="Tick02Icon" :size="16" /></template>
      </KimaListItem>
      <div v-if="model?.efforts" class="stats__efforts">
        <span class="stats__efforts-label"><Icon :icon="Idea01Icon" :size="14" />思考强度</span>
        <div class="stats__segment">
          <KimaButton v-for="effort in model.efforts" :key="effort" variant="text" :aria-pressed="effort === Agent.state.effort" @click="Agent.configure({ effort })">{{ efforts[effort] ?? effort }}</KimaButton>
        </div>
      </div>
    </KimaPopover>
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
.stats { display: flex; flex-wrap: wrap; align-items: center; column-gap: 12px; font-size: 13px; color: var(--faint); }
.stats__context { flex: none; }
/* 只给统计行里的触发钮设文字色；弹层里的压缩按钮用库自己的实心配色。 */
.stats :deep(button[aria-haspopup="dialog"]) { padding: 0 10px; font: inherit; }
.stats__model :deep(button[aria-haspopup="dialog"]) { max-width: 100%; color: var(--muted); }
.stats__model :deep(.kima-button__label), .stats__model .stats__trigger { min-width: 0; }
.stats__context :deep(button[aria-haspopup="dialog"]) { color: var(--faint); }
.stats__trigger { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.stats__trigger > :not(.stats__name) { flex: none; }
/* 模型名可缩可省略，图标、强度和展开箭头仍留在触发钮里。 */
.stats__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
/* 累计数据和上下文一起靠右，空间不足时一起换行，三个数字都不会被裁掉。 */
.stats__counts { display: flex; align-items: center; column-gap: 12px; margin-inline-start: auto; }
.stats__usage { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0 10px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.stats__usage > span { display: inline-flex; align-items: center; gap: 3px; }
.stats__efforts { margin-top: 6px; padding: 10px 12px 8px; border-top: 1px solid var(--line); }
.stats__efforts-label { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; font-size: 12px; color: var(--muted); }
/* 选中档用实底加深分段，深色下也能分辨，不需要覆盖悬停和按下规则。 */
.stats__segment { display: flex; gap: 2px; padding: 3px; border-radius: 12px; background: var(--soft); }
.stats__segment .kima-button { flex: 1; min-width: 0; padding: 0; border-radius: 9px; font-size: 13px; font-weight: inherit; color: var(--muted); }
.stats__segment .kima-button[aria-pressed="true"] { background: var(--soft-strong); color: var(--text); }
.stats__row { display: flex; justify-content: space-between; margin: 0 0 10px; font-size: 13px; }
.stats__row b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.stats__bar { margin: 0 0 2px; --kima-progress-linear-thickness: 6px; --kima-progress-color: var(--text); --kima-progress-track-color: var(--soft); }
.stats__ring { --kima-progress-circular-flat-diameter: 16px; --kima-progress-circular-thickness: 2.2px; --kima-progress-color: currentColor; --kima-progress-track-color: var(--ghost); }
.stats__hint { margin: 10px 0 14px; font-size: 12px; color: var(--faint); }
.stats__compact { width: 100%; font-size: 13.5px; font-weight: inherit; }
</style>
