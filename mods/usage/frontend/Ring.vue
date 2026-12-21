<!--
上下文圆环：输入岛底行的小圆环，显示上下文占比（before-ask 的 ratio），超过 85% 变错误色。
悬停出 m3e tooltip：占比、输入/输出/缓存 token、压缩阈值。数据来自 usage。
-->
<script setup lang="ts">
import { computed } from 'vue'
import '@m3e/web/progress-indicator' // 注册 m3e-circular-progress-indicator 元素
import '@m3e/web/tooltip' // 注册 m3e-tooltip 元素
import { usage } from './usage'

const NEAR_FULL = 0.85 // 超过这个占比圆环变错误色，提醒上下文快满了

// 圆环的值是 0~100 的百分比。
const value = computed(() => Math.round(usage.ratio * 100))
const nearFull = computed(() => usage.ratio > NEAR_FULL)

// token 数给人看：过千换成 k，tooltip 里短一点。
const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
</script>

<template>
    <m3e-circular-progress-indicator
        id="usage-context-ring"
        class="ring"
        :class="{ 'ring--full': nearFull }"
        :value="value"
        :max="100"
        aria-label="上下文占比"
    />
    <m3e-tooltip for="usage-context-ring" position="top">
        上下文 {{ value }}%<br />
        输入 {{ fmt(usage.input) }} · 输出 {{ fmt(usage.output) }}<br />
        缓存读 {{ fmt(usage.cacheRead) }} · 缓存写 {{ fmt(usage.cacheWrite) }}<br />
        压缩阈值 {{ fmt(usage.threshold) }} token
    </m3e-tooltip>
</template>

<style scoped>
.ring {
    --m3e-circular-flat-progress-indicator-diameter: 22px; /* 默认 40px 太大，输入岛底行放 22px 的小环 */
    --m3e-circular-progress-indicator-thickness: 3px;
}

.ring--full {
    --m3e-progress-indicator-color: var(--kima-error);
}
</style>
