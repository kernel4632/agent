<!--
对话页：上面是可滚动的消息，下方是随内容增高的输入区；扩展可在 App 外加顶栏。
滚动跟随到底；用户往上翻就脱离，再发送时恢复。全局配色和字体也在这里。
界面偏好（config.appearance）由 web/src/preferences.ts 映射成 <html data-appearance-*> 属性和内联变量：
data-appearance-scheme 决定深浅色（不再只跟系统走），-radius 覆盖 kima 的圆角 token，
-density 调消息间距，-motion 缩短过渡，-focus 加粗键盘焦点。默认值对应各属性缺席时的原样。
调用示例：<component :is="Components.App" />
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Agent } from './Agent'
import { Components } from './Extension'

const flow = ref<HTMLElement>()
const messages = ref<HTMLElement>()
let follow = true
let lastScrollTop = 0
let resize: ResizeObserver | undefined

// 离底部不到 80px 就算在跟随；用户主动往上翻就不再自动滚。
function scroll() {
  const element = flow.value!
  const top = element.scrollTop
  const distance = element.scrollHeight - top - element.clientHeight
  // 输入框变高也会拉大底部距离；只有实际向上滚动才退出跟随。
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
  follow = true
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

<style>
:root {
  /* 取自 grok.com 运行时的 --grok-* 设计变量（浅色 / 深色各量一次），名字改成本项目的用途 */
  --bg: #f9f8f7;                          /* --grok-bg-chat */
  --surface: #fefefc;                     /* --grok-bg-elevated：输入框 */
  --pane: #fefefc;                        /* --grok-bg-pane：弹出面板 */
  --bubble: #f0efed;                      /* --surface-user-bubble */
  --soft: rgba(51, 34, 0, .06);           /* --grok-bg-tertiary：代码、输出块 */
  --soft-strong: rgba(38, 26, 0, .08);    /* --grok-bg-secondary：加号按钮 */
  --soft-hover: rgba(41, 25, 0, .12);     /* 加号按钮悬停 */
  --hover: rgba(39, 20, 0, .05);          /* --grok-bg-hover */
  --line: #e6e5e3;                        /* --grok-border-secondary：输入框边框 */
  --line-soft: #f0efed;                   /* --grok-border-tertiary */
  --line-strong: #d4d3cf;                 /* --grok-border-primary */
  --text: #2c2c2b;                        /* --grok-text-primary */
  --muted: rgba(44, 44, 42, .62);         /* --grok-text-secondary */
  --faint: rgba(43, 43, 43, .44);         /* --grok-text-tertiary */
  --ghost: rgba(43, 43, 43, .18);         /* --grok-text-quaternary */
  --primary: #2c2c2b; --on-primary: #fff; /* --grok-bg-primary / --grok-text-on-primary：停止按钮 */
  --accent: #1084fe; --on-accent: #fff;   /* --grok-bg-accent-primary：发送按钮 */
  --accent-hover: #439bff;                /* 发送按钮悬停 */
  --danger: #ff263c; --warn: #d77f02; --success: #05a95f;
  --mono: ui-monospace, 'SF Mono', 'IBM Plex Mono', Menlo, Consolas, 'Noto Sans Mono CJK SC', monospace;
  /* Markdown 与代码高亮：沿用旧前端 --md-* 的分工，色相收成暖橙/蓝/绿三支，压暗到在 Grok 暖白底上读得清 */
  --md-heading: #b35c00; --md-strong: #b35c00; --md-em: #8a6a1f; --md-list: #c97a2a;
  --md-link: #0b6fdc; --md-code: #1d8048; --md-quote: #d9b26a;
  --md-keyword: #a626a4; --md-function: #2f62c8; --md-string: #3a8433; --md-number: #b35c00;
  --md-type: #9a6700; --md-variable: #c43b48; --md-operator: #0f7f8c; --md-comment: #8c8a85;
  /* 消息流和界面的间距；密度偏好只改这一个变量，History 的 gap 读它。 */
  --density-gap: 20px;
  /* 卡片和面板的圆角；圆角偏好把它换成 12px / 20px / 26px。 */
  --card-radius: 20px;
  color-scheme: light;
}
/* 偏好选深色时，不再看系统；属性由 preferences.ts 写。 */
:root[data-appearance-scheme='dark'] {
  /* kima 的深浅色靠这一对开关变量切换（var(开关, 值) 的拼接写法）；
     系统是浅色时手动选深色，必须把它们一起翻过来，否则 kima 的文字仍是深色、在深底上看不清。 */
  --lightningcss-light: ; --lightningcss-dark: initial;
  --bg: #1e1d1d; --surface: #191919; --pane: #282726; --bubble: #282726;
  --soft: rgba(255, 255, 255, .06); --soft-strong: rgba(255, 255, 255, .08); --soft-hover: rgba(255, 255, 255, .12); --hover: rgba(255, 255, 255, .06);
  --line: #383836; --line-soft: rgba(255, 255, 255, .06); --line-strong: #5f5e59;
  --text: #e6e5e3; --muted: rgba(230, 229, 227, .65); --faint: rgba(229, 229, 227, .47); --ghost: rgba(232, 232, 225, .13);
  --primary: #e6e5e3; --on-primary: #1e1d1d; --on-accent: #1e1d1d; --accent-hover: #399bff;
  --warn: #ff9800; --success: #00c972;
  --md-heading: #f2a65a; --md-strong: #f2a65a; --md-em: #e3c47f; --md-list: #c98a4a;
  --md-link: #5aa9ff; --md-code: #7fd39b; --md-quote: #8a6d3b;
  --md-keyword: #c792ea; --md-function: #82aaff; --md-string: #a8d68a; --md-number: #f2a65a;
  --md-type: #e5c07b; --md-variable: #f07c87; --md-operator: #67c6d0; --md-comment: #7d7b77;
  color-scheme: dark;
}
/* 没有偏好时跟随系统（preferences.ts 启动时会先写 light / dark，这里讨好手动改配置和演示模式）。 */
@media (prefers-color-scheme: dark) {
  :root:not([data-appearance-scheme]) {
    --lightningcss-light: ; --lightningcss-dark: initial;
    --bg: #1e1d1d; --surface: #191919; --pane: #282726; --bubble: #282726;
    --soft: rgba(255, 255, 255, .06); --soft-strong: rgba(255, 255, 255, .08); --soft-hover: rgba(255, 255, 255, .12); --hover: rgba(255, 255, 255, .06);
    --line: #383836; --line-soft: rgba(255, 255, 255, .06); --line-strong: #5f5e59;
    --text: #e6e5e3; --muted: rgba(230, 229, 227, .65); --faint: rgba(229, 229, 227, .47); --ghost: rgba(232, 232, 225, .13);
    --primary: #e6e5e3; --on-primary: #1e1d1d; --on-accent: #1e1d1d; --accent-hover: #399bff;
    --warn: #ff9800; --success: #00c972;
    --md-heading: #f2a65a; --md-strong: #f2a65a; --md-em: #e3c47f; --md-list: #c98a4a;
    --md-link: #5aa9ff; --md-code: #7fd39b; --md-quote: #8a6d3b;
    --md-keyword: #c792ea; --md-function: #82aaff; --md-string: #a8d68a; --md-number: #f2a65a;
    --md-type: #e5c07b; --md-variable: #f07c87; --md-operator: #67c6d0; --md-comment: #7d7b77;
    color-scheme: dark;
  }
}
/* 圆角偏好：直接换 kima 的圆角 token，面板、卡片、输入框和控件跟着变。 */
:root[data-appearance-radius='compact'] {
  --card-radius: 12px;
  --kima-radius-control: 4px; --kima-radius-md: 4px; --kima-radius-m: 4px; --kima-radius-lg: 6px; --kima-radius-l: 6px;
  --kima-radius-panel: 8px; --kima-radius-card: 8px; --kima-radius-alert: 8px; --kima-radius-overlay: 10px; --kima-radius-island: 12px;
}
:root[data-appearance-radius='round'] {
  --card-radius: 26px;
  --kima-radius-control: 16px; --kima-radius-md: 12px; --kima-radius-m: 12px; --kima-radius-lg: 18px; --kima-radius-l: 18px;
  --kima-radius-panel: 24px; --kima-radius-card: 26px; --kima-radius-alert: 20px; --kima-radius-overlay: 28px; --kima-radius-island: 28px;
}
/* 密度偏好只改消息流和输入区的间距。 */
:root[data-appearance-density='compact'] { --density-gap: 12px; }
:root[data-appearance-density='comfortable'] { --density-gap: 28px; }
/* 动效偏好：去掉装饰性过渡和动画，保留 kima 自己的状态反馈下限。 */
:root[data-appearance-motion='reduced'] *, :root[data-appearance-motion='reduced'] *::before, :root[data-appearance-motion='reduced'] *::after {
  animation: none !important;
  transition: none !important;
  scroll-behavior: auto !important;
}
/* 偏好选浅色时同理：系统是深色也要把 kima 的开关翻回浅色档。 */
:root[data-appearance-scheme='light'] {
  --lightningcss-light: initial; --lightningcss-dark: ;
}
* { box-sizing: border-box; }
html, body, #app { height: 100%; margin: 0; }
body { background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif; font-size: 15px; -webkit-font-smoothing: antialiased; }
button:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* 增强键盘焦点：轮廓加粗、离元素更远，颜色始终用强调色。 */
:root[data-appearance-focus='strong'] :focus-visible { outline: 3px solid var(--accent) !important; outline-offset: 3px !important; }
/* 触摸和鼠标同一套设计：视觉要小的按钮加 .hit，透明外扩 6px，把可点区域补到 ≥40px，外观不变。
   宿主自己的圆钮已换 kima（自带 state layer），这条留给扩展的小圆钮用。 */
.hit { position: relative; }
.hit::after { content: ''; position: absolute; inset: -6px; border-radius: inherit; }
.shimmer { background: linear-gradient(90deg, var(--faint) 0%, var(--faint) 40%, var(--text) 50%, var(--faint) 60%, var(--faint) 100%); background-size: 300% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: shimmer 2s linear infinite; }
@keyframes shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }

.app { display: flex; flex-direction: column; height: 100dvh; }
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
.app__flow > .app__column { padding-block-end: var(--message-fade); }
/* 非浮动滚动条也要给两栏留一样的边，避免窄屏时消息与输入框错位。 */
.app__flow, .app__dock { scrollbar-gutter: stable both-edges; }
.app__column { width: 100%; max-width: 796px; margin: 0 auto; padding: 0 16px; }
.app__empty { margin: 30vh 0 0; text-align: center; font-size: 28px; font-weight: 450; letter-spacing: -.01em; color: var(--text); }
.app__dock { flex: none; padding: 24px 0 max(6px, env(safe-area-inset-bottom)); overflow: hidden; }
@media (max-width: 640px) {
  .app__flow { padding-top: 40px; }
  .app__column { padding: 0 12px; }
  .app__empty { font-size: 22px; }
}
</style>
