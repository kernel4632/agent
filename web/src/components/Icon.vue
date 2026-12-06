<!--
所有图标的唯一入口：转发给 kima 的 KimaIcon（同生态、同 props），按尺寸算线宽（做法沿用旧前端 ui/Icon.vue）。
线宽用屏幕像素计（non-scaling-stroke），不随图标缩放：小图标线条不至于细到发虚，大图标也不会粗笨。

2026-12 实测调粗：旧公式 14px→1.3、20px→1.5，顶栏 18px 只有 1.43px，深色底（#1e1d1d）上几乎看不见，
比大重构前（18px→2px）细了 28%。现在按「24px 设计稿的 2px」等比换算，再给 20px 以下托底：
  14 / 16 / 18px → 1.75px（下限，20px 及以下同一档，深底上仍清晰）
  20px → 1.8px，22px → 1.98px，24px 及以上 → 2px（上限，与 kima 默认一致，大图标不粗笨）
对外 props 与用法完全不变（{ icon, size }），扩展经组件表使用，接口不可动。
调用示例：<Icon :icon="Clock01Icon" :size="14" />、<Icon :icon="PlusSignIcon" :size="20" />
-->
<script setup lang="ts">
import { computed } from 'vue'
import { KimaIcon } from '@kernel4632/kima'

const props = withDefaults(defineProps<{ icon: any; size?: number }>(), { size: 16 })
// 24px 设计尺寸下线宽 2px，按尺寸等比缩到屏幕像素；下限 1.75、上限 2，避免小图标发虚、大图标粗笨。
const STROKE_PER_SIZE = 2 / 24
const MIN_STROKE = 1.75
const MAX_STROKE = 2
const stroke = computed(() => {
  const size = Number(props.size) || 16
  const scaled = Math.min(MAX_STROKE, Math.max(MIN_STROKE, size * STROKE_PER_SIZE))
  return Number(scaled.toFixed(2))
})
</script>

<template>
  <KimaIcon class="icon" :icon="icon" :size="size" :stroke-width="stroke" aria-hidden="true" />
</template>

<style scoped>
.icon { display: inline-block; flex: none; vertical-align: middle; pointer-events: none; }
.icon :deep(*) { vector-effect: non-scaling-stroke; }
</style>
