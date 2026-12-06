<!--
一段“模型没说话”的过程：本次请求、思考、工具调用按发生顺序排成一列。
里面有东西正在流式或运行时整段展开；全部结束后收成一行图标概括（用时、思考几段、几个工具）；
有失败的工具就保持展开；用户手动点过以用户为准。只有一条请求时不折叠，直接显示那条 RequestStatus。
折叠骨架交给 KimaCollapsible，收起 / 展开的动画（含流式内容长高的中途补间）也归它。
调用示例：<component :is="Components.Process" :steps="steps" :live="true" />
-->
<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import { KimaCollapsible } from '@kernel4632/kima'
import { ArrowRight01Icon, CancelCircleIcon, Clock01Icon, Idea01Icon, Wrench01Icon } from '@hugeicons/core-free-icons'
import { Components } from '../Extension'
import { preferences } from '../preferences'
import { duration } from '../format'
import { useFold } from '../bits'
import type { Step } from '../history'

const props = defineProps<{ steps: Step[]; live: boolean }>()
const count = (kind: Step['kind'], state?: string) =>
  props.steps.filter(step => step.kind === kind && (!state || (step.kind === 'tool' && step.state === state))).length
const failed = computed(() => count('tool', 'failed'))
// 折叠手感共用：手动优先；没点过按「自动展开开着且进行中，或有失败」。
const { open, flip } = useFold(() => (preferences.autoExpandTools && props.live) || failed.value > 0)
const single = computed(() => props.steps.length === 1 && props.steps[0]!.kind === 'request')   // 只有一条请求就不折叠

// 概括行的事实：用时、思考段数、工具调用数、失败数。
const facts = computed(() => [
  {
    icon: Clock01Icon,
    value: duration(props.steps.reduce((sum, step) => sum + (step.kind === 'request' ? step.request?.duration ?? 0 : 0), 0)),
    meaning: '请求耗时',
  },
  ...(count('thinking') ? [{ icon: Idea01Icon, value: String(count('thinking')), meaning: '思考段数' }] : []),
  ...(count('tool') ? [{ icon: Wrench01Icon, value: String(count('tool')), meaning: '工具调用' }] : []),
  ...(failed.value ? [{ icon: CancelCircleIcon, value: String(failed.value), meaning: '失败的工具' }] : []),
])
// 进行中：一句话说正在做什么（这是事实：取最后一个仍在进行的步骤）。
const doing = computed(() => {
  const step = props.steps.findLast(item => item.kind === 'request' ? item.live || item.retry
    : item.kind === 'thinking' ? item.live
    : ['writing', 'waiting', 'running'].includes(item.state))
  if (!step || step.kind === 'request') return step?.kind === 'request' && step.retry ? '等待重试' : '正在请求模型'
  if (step.kind === 'thinking') return '正在思考'
  return { writing: `正在写 ${step.name} 调用`, waiting: `准备运行 ${step.name}`, running: `正在运行 ${step.name}` }[step.state as 'writing']
})
</script>

<template>
  <div v-if="single" class="process">
    <component :is="Components.RequestStatus" :step="steps[0]" />
  </div>
  <KimaCollapsible v-else class="process" :class="{ 'is-open': open }" :open="open" @update:open="flip">
    <template #trigger>
      <span v-if="live" class="shimmer">{{ doing }}</span>
      <template v-else>
        <span v-for="item in facts" :key="item.meaning" class="process__fact" :class="{ 'is-failed': item.meaning === '失败的工具' }">
          <Icon :icon="item.icon" :size="16" />{{ item.value }}
        </span>
      </template>
      <Icon class="process__chevron" :icon="ArrowRight01Icon" :size="14" />
    </template>
    <div class="process__body">
      <template v-for="step in steps" :key="step.key">
        <component :is="Components.RequestStatus" v-if="step.kind === 'request'" :step="step" />
        <component :is="Components.Thinking" v-else-if="step.kind === 'thinking'" :text="step.text" :live="step.live" />
        <component :is="Components.ToolCall" v-else :step="step" />
      </template>
    </div>
  </KimaCollapsible>
</template>

<style scoped>
/* 排版走 flex；折叠皮肤归 kima 卡片默认。 */
.process {
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  color: var(--faint);
}

.process__fact {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.process__fact.is-failed { color: var(--danger); }

.process__chevron {
  margin-left: -6px;
  transition: transform .2s ease;
}

.is-open .process__chevron { transform: rotate(90deg); }

.process__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-left: 7px;
  padding-left: 15px;
  border-left: 1px solid var(--line);
}
</style>
