<!--
一段思考：正在思考时半展开，固定高度的小窗只露最新几行并跟着滚到底，顶部渐隐，标题取思考里最新的 **加粗小标题**；
想完收成一行，只留标题或第一句；点开看全文。用户点过之后以用户为准。
正文用和回答同一个 Markdown 解析（markstream-vue），但不上色：思考是次要信息，只保留加粗和行内代码的区分。
折叠骨架交给 KimaCollapsible；它的 open 只有开 / 关两态，这里把三态折算进去（toggle 里换算）。
调用示例：<component :is="Components.Thinking" :text="text" :live="false" />
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import MarkdownRender from 'markstream-vue'
import Icon from './Icon.vue'
import { KimaCollapsible } from '@kernel4632/kima'
import { ArrowRight01Icon, Idea01Icon } from '@hugeicons/core-free-icons'

const props = defineProps<{ text: string; live: boolean }>()
const manual = ref<boolean | null>(null)      // 用户点过没：null = 没点过
const window_ = ref<HTMLElement>()
// 三态：预览（思考中）、全文、收起。用户没点过时，思考中给预览、想完自动收起。
// 三态折算成 KimaCollapsible 的开/关：用户点过听用户的，没点过看是否在思考
const mode = computed(() => manual.value === true
  ? 'full'
  : manual.value === false
    ? 'closed'
    : props.live ? 'preview' : 'closed')
const title = computed(() => [...props.text.matchAll(/\*\*([^*\n]{2,40})\*\*/g)].at(-1)?.[1])            // 最新的加粗小标题
const summary = computed(() => title.value ?? props.text.trim().split(/[。.!！?？\n]/)[0])                 // 收起后的一行摘要

// 预览态点一下收到的 update:open 是 false：翻译成“放成全文”。
function toggle(value: boolean) {
  manual.value = !value && mode.value === 'preview' ? true : value
}

// 小窗跟着最新内容滚到底。
watch(() => props.text, async () => {
  if (mode.value !== 'preview') return
  await nextTick()
  window_.value?.scrollTo({ top: window_.value.scrollHeight })
}, { immediate: true })
</script>

<template>
  <KimaCollapsible class="thinking" :class="`is-${mode}`" :open="mode !== 'closed'" @update:open="toggle">
    <template #trigger>
      <Icon class="thinking__state" :icon="Idea01Icon" :size="16" />
      <span v-if="live" class="shimmer">{{ title ?? '正在思考' }}</span>
      <span v-else class="thinking__summary">{{ summary }}</span>
      <Icon class="thinking__chevron" :icon="ArrowRight01Icon" :size="14" />
    </template>
    <div ref="window_" class="thinking__body">
      <MarkdownRender
        mode="chat" html-policy="escape" render-code-blocks-as-pre
        :content="text.trim()" :final="!live" :fade="false" :typewriter="false"
        :smooth-streaming="false" :viewport-priority="false"
      />
    </div>
  </KimaCollapsible>
</template>

<style scoped>
/* 排版走 flex；折叠皮肤归 kima 卡片默认。思考正文是次要信息，字号小一档。 */
.thinking {
  font-size: 13.5px;
  color: var(--faint);
}

.thinking__state { flex: none; }

.thinking__summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thinking__chevron {
  margin-left: auto;
  opacity: .6;
  transition: transform .2s ease, opacity .15s;
}

.is-full .thinking__chevron {
  transform: rotate(90deg);
  opacity: 1;
}

.thinking__body {
  margin: 0 0 8px;
  color: var(--muted);
  font-size: 13.5px;
  line-height: 1.7;
}

/* 预览小窗：限高 + 底部渐隐；只有加粗和行内代码用主题令牌着色。 */
.is-preview .thinking__body {
  max-height: 110px;
  overflow: hidden;
  -webkit-mask-image: linear-gradient(to bottom, transparent, #000 44px);
  mask-image: linear-gradient(to bottom, transparent, #000 44px);
}

.thinking__body :deep(.strong-node) {
  font-weight: 550;
  color: var(--text);
}

.thinking__body :deep(.inline-code) {
  padding: 0 4px;
  border-radius: 5px;
  background: var(--soft);
  color: inherit;
  font: .9em var(--mono);
}
</style>
