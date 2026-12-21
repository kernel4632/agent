<!--
TUI 顶栏的时钟：本机时间，每秒走一格。显示格式读 config.clock.format（设置里改），没填用 HH:mm:ss。
和网页的 frontend/Clock.vue 一个套路，组件是 vue-termui 的 Box / Text。
-->
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue-termui'
import { Text } from 'vue-termui'
import { config } from 'frontend'
import dayjs from 'dayjs'

const time = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
    timer = setInterval(() => {
        time.value = Date.now()
    }, 1000)
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
    <Text dim>{{ dayjs(time).format(config.clock?.format ?? 'HH:mm:ss') }}</Text>
</template>
