<!--
顶栏的服务器时间：打开时问一次后端 /api/clock，记下和本机的时差，之后每秒自己走。
-->
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import dayjs from 'dayjs'

const offset = ref(0)
const text = ref('')
let timer: ReturnType<typeof setInterval> | undefined

const tick = () => { text.value = dayjs(Date.now() + offset.value).format('HH:mm:ss') }

onMounted(async () => {
  tick()
  timer = setInterval(tick, 1000)
  const { now } = await fetch('/api/clock').then(response => response.json())
  offset.value = now - Date.now()
  tick()
})

onUnmounted(() => clearInterval(timer))
</script>

<template>
  <span class="clock" title="服务器时间">{{ text }}</span>
</template>

<style scoped>
.clock {
  font-variant-numeric: tabular-nums;
  color: #6b6b66;
}
</style>
