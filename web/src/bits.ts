/*
聊天流共用的小件：折叠手感、事实行、转圈。三处以上组件重复的样式在这里收口；
排版规则（.facts / .fact / .spin）在 theme.css，全局类。

调用示例：
    const fold = useFold(() => 条件)          // 手动优先、自动兜底的折叠状态
    <FactLine :facts="[{ icon, value, meaning }]"/>   // 图标 + 数值 + 悬停含义的一排事实
    <Spin label="请求模型"/>                  // 16px 转圈（尺寸与颜色由 theme.css 统一）
*/

import { computed, defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { KimaProgress } from '@kernel4632/kima'
import Icon from './components/Icon.vue'

/*
折叠手感：三个折叠组件（Process / Thinking / ToolCall）同一套规则——
用户点过以用户为准（manual 记住最后选择）；没点过按 automatic() 决定，通常读偏好「自动展开工具过程」。
返回的 open 是只读 computed，交给 KimaCollapsible 的 :open；用户点击时把 update:open 记进 manual。
*/
export function useFold(automatic: () => boolean) {
  const manual = ref<boolean | null>(null)        // null = 用户还没点过
  const open = computed(() => manual.value ?? automatic())   // 手动优先，自动兜底
  const flip = (value: boolean) => { manual.value = value }  // KimaCollapsible 的 update:open 落到这里
  return { open, manual, flip }
}

// 一条「事实」：图标 + 数值 + 悬停含义；可选 mark 附加到行类名（如 'failed' 染危险色）。
export interface Fact { icon: Component; value: string; meaning: string; mark?: string }

export const FactLine = defineComponent({
  props: { facts: { type: Array, required: true } },
  setup: (props: { facts: Fact[] }) => () => h('span', { class: 'facts' },
    props.facts.map(item => h('span', { class: ['fact', item.mark ? `fact--${item.mark}` : null], title: item.meaning },
      [h(Icon, { icon: item.icon, size: 14 }), item.value]))),
})

// 转圈：尺寸与颜色统一由 theme.css 的 --kima-progress-circular-* 令牌提供，这里不写 CSS。
export const Spin = defineComponent({
  props: { label: { type: String, required: true } },
  setup: (props: { label: string }) => () =>
    h(KimaProgress, { class: 'spin', mode: 'circular', indeterminate: true, label: props.label }),
})
