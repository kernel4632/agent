<!--
一次模型请求：只在 request-start 真正到达后出现。
进行中：转圈、模型、是否已收到首字、计时；失败待重试：原因和倒计时；结束后：首字、耗时、输入 / 输出 / 缓存 token。
数据读消息上的 request，随历史保存；没报的用量显示“无”，不当 0。
整行是 KimaCollapsible 的 trigger：有报错才点得开（展开看报错全文），没报错时禁用、当纯状态行看。
调用示例：<component :is="Components.RequestStatus" :step="{ kind: 'request', key, request }" />
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { KimaCollapsible, KimaProgress } from '@kernel4632/kima'
import {
  AiBrain01Icon, Alert02Icon, ArchiveIcon, ArrowDown02Icon, ArrowUp02Icon,
  Clock01Icon, Database01Icon, FlashIcon,
} from '@hugeicons/core-free-icons'
import type { Step } from '../history'
import { duration, tokens } from '../format'

const props = defineProps<{ step: Extract<Step, { kind: 'request' }> }>()
const now = ref(Date.now())
const open = ref(false)
let timer = 0
// 只在“进行中 / 等重试”时走表；step 对象每次推送都会换新，所以只看这个布尔值。
watch(() => Boolean(props.step.live || props.step.retry), active => {
  clearInterval(timer)
  now.value = Date.now()
  if (active) timer = window.setInterval(() => { now.value = Date.now() }, 250)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(timer))

const errors = computed(() => props.step.errors ?? [])
const tone = computed(() => props.step.live ? 'live' : props.step.retry ? 'retry' : errors.value.length ? 'failed' : 'done')
const compact = computed(() => props.step.compact || props.step.live?.compact)          // 压缩请求的图标和文案不同
const model = computed(() => props.step.live?.model ?? props.step.request?.model ?? '')

// 行上的事实：图标 + 数值 + 悬停含义；进行中显示首字和已用时间，结束后显示完整指标。
const facts = computed(() => {
  const { live, request } = props.step
  if (live) return [
    { icon: FlashIcon, value: live.first ? duration(live.first) : '…', meaning: '首字' },
    { icon: Clock01Icon, value: duration(now.value - live.start), meaning: '已用时间' },
  ]
  if (!request) return []
  const usage = request.usage
  return [
    ...(request.first !== undefined ? [{ icon: FlashIcon, value: duration(request.first), meaning: '首字' }] : []),
    { icon: Clock01Icon, value: duration(request.duration), meaning: '总耗时' },
    { icon: ArrowUp02Icon, value: tokens(usage?.input), meaning: '输入 token' },
    { icon: ArrowDown02Icon, value: tokens(usage?.output), meaning: '输出 token' },
    { icon: Database01Icon, value: tokens(usage?.cacheRead), meaning: '缓存命中 token' },
  ]
})
const problem = computed(() => props.step.retry
  ? `${Math.max(0, Math.ceil((props.step.retry.until - now.value) / 1000))}s 后第 ${props.step.retry.attempt + 1} 次尝试`
  : `失败 ${errors.value.length} 次，已自动重试`)
</script>

<template>
      <KimaCollapsible
        class="request" :class="`is-${tone}`" :open="open" :disabled="!errors.length"
        @update:open="open = $event"
      >
    <template #trigger>
      <span class="request__state" :title="compact ? '压缩请求' : '模型请求'">
        <KimaProgress v-if="tone === 'live'" class="spin" mode="circular" indeterminate :label="model || '请求模型'" />
        <Icon v-else-if="errors.length" :icon="Alert02Icon" :size="16" />
        <Icon v-else :icon="compact ? ArchiveIcon : AiBrain01Icon" :size="16" />
      </span>
      <template v-if="errors.length && !step.live">
        <span class="request__problem">{{ problem }}</span>
        <span class="request__reason">{{ errors.at(-1)!.content }}</span>
      </template>
      <template v-else>
        <span class="request__model">
          {{ model }}<template v-if="step.live && step.live.attempt > 1"> · 第 {{ step.live.attempt }} 次</template>
        </span>
        <span v-for="item in facts" :key="item.meaning" class="request__fact" :title="item.meaning">
          <Icon :icon="item.icon" :size="14" />{{ item.value }}
        </span>
      </template>
    </template>
    <pre class="request__error">{{ errors.map(error => error.content).join('\n') }}</pre>
  </KimaCollapsible>
</template>

<style scoped>
/* 排版走 flex；折叠皮肤归 kima 卡片默认；等宽数字让指标不跳动。 */
.request {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--faint);
}

.request__state {
  display: inline-flex;
  align-items: center;
  flex: none;
}

.request__model {
  flex: none;
  color: var(--muted);
}

.is-live .request__model { color: var(--text); }

.request__fact {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.request__problem {
  flex: none;
  color: var(--warn);
}

.is-retry .request__state, .is-failed .request__state { color: var(--warn); }

.request__reason {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.request__error {
  margin: 2px 0 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--soft);
  color: var(--muted);
  font: 12px/1.6 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
