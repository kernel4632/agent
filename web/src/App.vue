<!--
对话页：上面是可滚动的消息，下方是随内容增高的输入区；扩展可在 App 外加顶栏。
滚动跟随到底；用户往上翻就脱离，再发送时恢复。
主题颜色、字体、kima 令牌全在 theme.css（main.ts import），这里只有页面排版。
调用示例：<component :is="Components.App" />
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Agent } from './Agent'
import { Components } from './Extension'

const flow = ref<HTMLElement>()
const messages = ref<HTMLElement>()
let follow = true            // 是否贴着底部；用户上翻就暂时脱离
let lastScrollTop = 0
let resize: ResizeObserver | undefined

// 离底部不到 80px 就算在跟随；只有实际向上滚动才退出跟随（输入框变高不算）。
function scroll() {
  const element = flow.value!
  const top = element.scrollTop
  const distance = element.scrollHeight - top - element.clientHeight
  if (distance < 80) follow = true
  else if (top < lastScrollTop) follow = false
  lastScrollTop = top
}
function scrollToEnd() {
  const element = flow.value!
  if (!follow) return
  element.scrollTop = element.scrollHeight
  lastScrollTop = element.scrollTop
}

watch(() => Agent.state.history.filter(message => message.role === 'user').at(-1)?.id, () => {
  follow = true                                   // 发送新消息后恢复跟随
  scrollToEnd()
}, { flush: 'post' })

onMounted(() => {
  // Markdown 逐帧排版、输入框换行都会改变可见的底部，直接跟随实际尺寸。
  resize = new ResizeObserver(scrollToEnd)
  resize.observe(flow.value!)
  resize.observe(messages.value!)
})
onBeforeUnmount(() => resize?.disconnect())
</script>

<template>
  <main class="app">
    <div ref="flow" class="app__flow" @scroll="scroll">
      <div ref="messages" class="app__column">
        <p v-if="!Agent.state.history.length && !Agent.state.running" class="app__empty">有什么可以帮你？</p>
        <component :is="Components.History" v-else />
      </div>
    </div>
    <div class="app__dock">
      <div class="app__column">
        <component :is="Components.Composer" />
        <component :is="Components.Stats" />
      </div>
    </div>
  </main>
</template>

<style scoped>
* { box-sizing: border-box; }
html, body, #app { height: 100%; margin: 0; }

body {
  background: var(--bg);
  color: var(--text);
  font-family: system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif;
  font-size: 15px;
  -webkit-font-smoothing: antialiased;
}

button:focus-visible, textarea:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* 增强键盘焦点：轮廓加粗、离元素更远，颜色始终用强调色。 */
:root[data-appearance-focus='strong'] :focus-visible {
  outline: 3px solid var(--accent) !important;
  outline-offset: 3px !important;
}

.app {
  display: flex;
  flex-direction: column;
  height: 100dvh;
}

.app__flow {
  --message-fade: var(--kima-space-6, 1.5rem);
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-top: 72px;
  /* 消息经过底边时逐渐变透明，输入框不参与渐隐。 */
  mask-image: linear-gradient(to bottom, #000 calc(100% - var(--message-fade)), transparent);
}

/* 滚到底时用同样高的留白承接渐隐，让最后一行能完整读完。 */
.app__flow > .app__column {
  padding-block-end: var(--message-fade);
}

/* 非浮动滚动条也要给两栏留一样的边，避免窄屏时消息与输入框错位。 */
.app__flow, .app__dock { scrollbar-gutter: stable both-edges; }

.app__column {
  width: 100%;
  max-width: 796px;
  margin: 0 auto;
  padding: 0 16px;
}

.app__empty {
  margin: 30vh 0 0;
  text-align: center;
  font-size: 28px;
  font-weight: 450;
  letter-spacing: -.01em;
  color: var(--text);
}

.app__dock {
  flex: none;
  padding: 24px 0 max(6px, env(safe-area-inset-bottom));
  overflow: hidden;
}

@media (max-width: 640px) {
  .app__flow { padding-top: 40px; }
  .app__column { padding: 0 12px; }
  .app__empty { font-size: 22px; }
}
</style>
