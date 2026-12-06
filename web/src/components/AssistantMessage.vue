<!--
模型说的一段话：Markdown 渲染，没有气泡，像正文一样铺开。
解析交给 markstream-vue（旧前端同款）：它按块增量解析，没写完的加粗、表格、代码块也能稳稳显示，不会整段闪烁重排。
流式时匀速追上已收到的文字（布局不跳），末尾跟一个光标；结束后立刻显示全文。
颜色只表达结构：标题和加粗是暖橙（扫一眼就看到重点），链接蓝、行内代码绿、引用退成次要文字；变量都在 theme.css。
代码块换成组件表里的 CodeBlock，扩展换掉它就能改所有代码块。
调用示例：<component :is="Components.AssistantMessage" :text="text" :live="true" />
-->
<script lang="ts">
import { defineComponent, h } from 'vue'
import { setCustomComponents } from 'markstream-vue'
import 'markstream-vue/index.css'
import { Components } from '../Extension'

// 每次渲染时才去组件表里取 CodeBlock，扩展后来换掉也立刻生效。
setCustomComponents('answer', {
  code_block: defineComponent({
    props: { node: { type: Object, required: true } },
    setup: block => () => h(Components.CodeBlock, { code: block.node.code ?? '', language: block.node.language }),
  }),
})
</script>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import MarkdownRender from 'markstream-vue'

const props = defineProps<{ text: string; live: boolean }>()
const shown = ref(props.live ? 0 : props.text.length)   // 已经显示到第几个字
let frame = 0

// 每帧追一点：落后越多追得越快，保证不会被积压的片段拖住。
function tick() {
  const gap = props.text.length - shown.value
  if (gap > 0) shown.value += Math.max(1, Math.ceil(gap / 12))
  frame = gap > 0 ? requestAnimationFrame(tick) : 0
}
watch(() => [props.text, props.live], () => {
  if (!props.live) { shown.value = props.text.length; return }
  if (!frame) frame = requestAnimationFrame(tick)
}, { immediate: true })
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <div class="assistant" :class="{ 'is-live': live }">
    <MarkdownRender
      custom-id="answer" mode="chat" html-policy="escape" :content="text.slice(0, shown)" :final="!live"
      :fade="false" :typewriter="false" :smooth-streaming="false" :max-live-nodes="220" :viewport-priority="false"
    />
  </div>
</template>

<style scoped>
/* 正文的排版基线；块的间距用 markstream 自己的默认，不逐块接管。 */
.assistant {
  color: var(--text);
  font-size: 16px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.assistant :deep(.markstream-vue) {
  font-size: inherit;
  line-height: inherit;
}

/* markstream 每块包两层 .node-slot > .node-content，首尾块的外边距要落到真正的元素上。 */
.assistant :deep(.node-slot:first-child > .node-content > *) { margin-top: 0; }
.assistant :deep(.node-slot:last-child > .node-content > *) { margin-bottom: 0; }

/* 流式光标：正文或标题的末尾跟一个呼吸的小圆点。 */
.is-live :deep(.node-slot:last-child > .node-content > :is(.paragraph-node, .heading-node))::after {
  content: '';
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-left: 4px;
  border-radius: 50%;
  background: var(--text);
  vertical-align: middle;
  animation: pulse 1s ease-in-out infinite;
}
</style>
