<!--
输入框下面的一行：既是状态也是操作，照旧版的结构——左侧是「模型与思考强度」胶囊触发钮，
右侧是累计用量和「上下文占用」胶囊触发钮；两个面板都从底栏向上弹出，由 KimaMorph 补显隐与高度过渡。
控件原子（按钮、列表行、进度、徽章）全部走 kima；模型的选中态与强度分段沿用旧版面板的排版。
调用示例：<component :is="Components.Stats" />
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { RequestRecord } from '@kernel4632/agent-core'
import Icon from './Icon.vue'
import { KimaButton, KimaBadge, KimaMorph, KimaProgress } from '@kernel4632/kima'
import { ArrowDown01Icon, ArrowDown02Icon, ArrowUp02Icon, Database01Icon, Idea01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Agent } from '../Agent'

// 旧版是二选一的面板状态：'model' | 'context' | null，互斥由它保证。
const panel = ref<'model' | 'context' | null>(null)
const efforts: Record<string, string> = { minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高' }
const model = computed(() => Agent.state.models.find(item => item.id === Agent.state.model))
// 面板候选按 id 去重：供应商配置里同一模型可能登记两次（实测快照里就出现两条同 id 的 rwkv-test），
// 画两行一样的没意义，还会撞 v-for 的 key。停用的供应商（off）不在候选里，但当前模型要留着，否则名字显示不出来。
const models = computed(() => {
  const seen = new Set<string>()
  return Agent.state.models.filter(item => {
    if (seen.has(item.id)) return false
    seen.add(item.id)
    return !item.off || item.id === Agent.state.model
  })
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

/** @param {string} id */
function choose(id: string) { Agent.configure({ model: id }) }
/** 旧版语义：点外关闭当前面板。 */
function closePanel(event: FocusEvent) {
  const next = event.relatedTarget
  if (next instanceof Element && next.closest('.stats')) return // 焦点还在底栏内，继续操作
  panel.value = null
}
function compact() { panel.value = null; Agent.compact() }
</script>

<template>
  <div class="stats" @focusout="closePanel($event)">
    <!-- 左侧触发钮：模型名 + 强度徽章 + 展开箭头，旧版同款胶囊。 -->
    <KimaButton variant="tonal" class="stats__model" :class="{ 'is-open': panel === 'model' }"
      :aria-expanded="panel === 'model'" title="模型与思考强度" @click="panel = panel === 'model' ? null : 'model'">
      <span class="stats__name" :title="model?.name ?? Agent.state.model">{{ model?.name ?? Agent.state.model }}</span>      <KimaBadge v-if="Agent.state.effort && model?.efforts" variant="neutral" title="思考强度">
        <template #leading><Icon :icon="Idea01Icon" :size="12" /></template>
        {{ efforts[Agent.state.effort] ?? Agent.state.effort }}
      </KimaBadge>
      <Icon :icon="ArrowDown01Icon" :size="14" />
    </KimaButton>
    <!-- 右侧：累计用量常驻；上下文占用是第二个触发钮。 -->
    <span class="stats__usage" title="本次对话累计用量">
      <span title="输入 token"><Icon :icon="ArrowUp02Icon" :size="14" />{{ tokens(total.input) }}</span>
      <span title="输出 token"><Icon :icon="ArrowDown02Icon" :size="14" />{{ tokens(total.output) }}</span>
      <span title="缓存命中 token"><Icon :icon="Database01Icon" :size="14" />{{ tokens(total.cache) }}</span>
    </span>
    <KimaButton variant="tonal" class="stats__context" :class="{ 'is-open': panel === 'context' }"
      :aria-expanded="panel === 'context'" title="上下文占用（点开可压缩）" @click="panel = panel === 'context' ? null : 'context'">
      <KimaProgress mode="circular" :value="context.percent ?? 0" aria-hidden="true" />
      <span>{{ context.percent === undefined ? '无' : `${Math.round(context.percent)}%` }}</span>
    </KimaButton>

    <!-- 两个面板共用一棵节点树：Morph 的显隐通道让它们从底栏上方丝滑展开。 -->
    <KimaMorph class="stats__panels" :expanded="panel !== null" :data-morph-active="panel ?? undefined" label="底栏面板">      <div class="stats__panel stats__panel--left" :inert="panel !== 'model' || undefined" data-morph-when="expanded" data-morph-hidden="block" role="menu">
        <KimaButton v-for="item in models" :key="item.id" variant="standard" class="stats__option"
          role="menuitemradio" :aria-checked="item.id === Agent.state.model" @click="choose(item.id)">
          <span>{{ item.name }}</span>
          <Icon v-if="item.id === Agent.state.model" :icon="Tick02Icon" :size="16" />
        </KimaButton>
        <div v-if="model?.efforts" class="stats__efforts">
          <span class="stats__efforts-label"><Icon :icon="Idea01Icon" :size="14" />思考强度</span>
          <div class="stats__segment">
            <KimaButton v-for="effort in model.efforts" :key="effort" variant="standard"
              :class="{ 'is-on': effort === Agent.state.effort }" @click="Agent.configure({ effort })">{{ efforts[effort] ?? effort }}</KimaButton>
          </div>
        </div>
      </div>
      <div class="stats__panel stats__panel--right" :inert="panel !== 'context' || undefined" data-morph-when="expanded" data-morph-hidden="block">
        <p class="stats__row"><span>上下文</span><b>{{ tokens(context.used) }} / {{ tokens(context.limit) }}</b></p>
        <KimaProgress class="stats__bar" :value="context.percent ?? 0" label="上下文占用" />
        <p class="stats__hint">{{ context.compacted ? '刚压缩过，下一次请求后显示新的占用' : '最近一次请求的输入加输出' }}</p>
        <KimaButton variant="filled" class="stats__compact" :disabled="Agent.state.running" @click="compact">压缩上下文</KimaButton>
      </div>
    </KimaMorph>
  </div>
</template>

<style scoped>
.stats { position: relative; display: flex; align-items: center; gap: 12px; margin-block-start: var(--kima-space-2); font-size: 13px; color: var(--faint); }
/* 两个胶囊触发钮：软底常亮（照旧版 var(--soft-strong) 圆角胶囊），几何走 kima，文字色对齐旧版。 */
.stats__model, .stats__context {
  flex: none;
  font: inherit;
  font-size: 13px;
  font-weight: inherit;
  --kima-color-primary: var(--soft-strong);
  --kima-color-primary-hover: var(--soft-hover);
  --kima-color-primary-active: var(--soft-hover);
  --kima-color-on-primary: var(--text);
  --kima-button-height-s: 28px;
  --kima-button-min-width: 0;
  --kima-radius-lg: 14px;
}
.stats__model:hover, .stats__context:hover, .stats__model.is-open, .stats__context.is-open { --kima-color-primary: var(--soft-hover); }
.stats__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 用量数字紧贴在模型钮右侧（旧版排版），颜色对齐旧版的 79,79,78。 */
.stats__usage { display: flex; flex: none; flex-wrap: wrap; gap: 0 10px; height: 20px; min-width: 0; margin-left: 12px; overflow: hidden; white-space: nowrap; color: var(--faint); font-variant-numeric: tabular-nums; }
.stats__usage > span { display: inline-flex; align-items: center; gap: 3px; }
/* 面板层：绝对定位在底栏上方，Morph 负责展开时的高度与显隐补间。 */
.stats__panels { position: absolute; bottom: calc(100% + 6px); left: 0; right: 0; z-index: 5; pointer-events: none; }
.stats__panels[data-morph-expanded="true"] { pointer-events: auto; }
.stats__panel { overflow: clip; padding: 6px; border-radius: 18px; background: var(--pane); box-shadow: 0 12px 32px -12px rgba(30, 25, 15, .25); }
.stats__panel--left { width: min(280px, 100%); }
/* 两个面板都是显隐通道成员：非活动侧收成 0 高。未选任何面板时（expanded=false）两者都收。 */
.stats__panels[data-morph-active="context"] .stats__panel--left,
.stats__panels[data-morph-active="model"] .stats__panel--right { display: none; }
.stats__panel--right { width: min(280px, 100%); margin-left: auto; padding: 14px 16px 16px; }
.stats__option { display: flex; align-items: center; justify-content: space-between; width: 100%; font: inherit; font-size: 14.5px; color: var(--text); }
.stats__efforts { margin-top: 6px; padding: 10px 12px 8px; border-top: 1px solid var(--line); }
.stats__efforts-label { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; font-size: 12px; color: var(--muted); }
/* 思考强度分段：kima 无分段控件，按钮原子换成 KimaButton，选中档沿用旧版“浮起小卡片”的样式。 */
.stats__segment { display: flex; gap: 2px; padding: 3px; border-radius: 12px; background: var(--soft); }
.stats__segment .kima-button { flex: 1; min-width: 0; padding: 0; border-radius: 9px; font-size: 13px; font-weight: inherit; color: var(--muted); }
.stats__segment .kima-button.is-on { background: var(--pane); color: var(--text); box-shadow: 0 1px 3px rgba(0, 0, 0, .08); }
.stats__row { display: flex; justify-content: space-between; margin: 0 0 10px; font-size: 13px; }
.stats__row b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.stats__bar { margin: 0 0 2px; --kima-progress-linear-thickness: 6px; --kima-progress-color: var(--text); --kima-progress-track-color: var(--soft); }
.stats :deep(.kima-progress--circular) { --kima-progress-circular-flat-diameter: 16px; --kima-progress-circular-thickness: 2.2px; --kima-progress-color: currentColor; --kima-progress-track-color: var(--ghost); }
.stats__hint { margin: 10px 0 14px; font-size: 12px; color: var(--faint); }
.stats__compact { width: 100%; font-size: 13.5px; font-weight: inherit; }
</style>
