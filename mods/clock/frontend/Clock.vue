<!--
顶栏的服务器时间：打开时问一次后端 /api/clock，记下和本机的时差，之后每秒自己走。
显示格式读 config.clock.format（在设置里改），没填就用 config.ts 里的默认值。
-->
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import dayjs from 'dayjs'
import { config } from 'frontend'
import settings from '../config'

const offset = ref(0)
const time = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

onMounted(async () => {
    timer = setInterval(() => {
        time.value = Date.now() + offset.value
    }, 1000)
    const { now } = await fetch('/api/clock').then(response => response.json())
    offset.value = now - Date.now()
})

onUnmounted(() => clearInterval(timer))
</script>

<template>
    <span class="clock" title="服务器时间">{{
        dayjs(time).format(config.clock?.format ?? settings.fields.format.default)
    }}</span>
</template>

<style scoped>
.clock {
    font-variant-numeric: tabular-nums;
    color: var(--kima-on-surface-variant);
}

@media (max-width: 899px) {
    .clock {
        display: none;
    }
}
</style>
