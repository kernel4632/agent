/*
聊天流共用的小件：折叠手感、事实行、转圈。
样式上只做 flex 排版，颜色和几何走 kima 与 theme.css 的令牌。

调用示例：
    const fold = useFold(() => 条件)          // 手动优先、自动兜底的折叠状态
    <FactLine :facts="[{ icon, value, meaning }]"/>   // 图标 + 数值 + 悬停含义的一排事实
    <Spin label="请求模型"/>                  // 16px 转圈（尺寸由 theme.css 统一）
*/

import { computed, defineComponent, h, ref, type Component, type Ref } from 'vue'
import { KimaProgress } from '@kernel4632/kima'
import Icon from './components/Icon.vue'

/*
折叠手感：三个折叠组件（Process / Thinking / ToolCall）同一套规则——
用户点过以用户为准（manual 记住最后选择）；没点过按 automatic() 决定，通常读偏好「自动展开工具过程」。
返回的 open 是只读 computed，交给 KimaCollapsible 的 :open；用户点击时把 update:open 记进 manual。
*/
export function useFold(automatic: () => boolean): { open: Readonly<Ref<boolean>>; manual: Ref<boolean | null>; flip: (value: boolean) => void } {
  const manual = ref<boolean | null>(null)                                       // null = 用户还没点过
  const open = computed(() => manual.value ?? automatic())                       // 手动优先，自动兜底
  const flip = (value: boolean) => { manual.value = value }                     // KimaCollapsible 的 update:open 落到这里
  return { open, manual, flip }
}

// 一条「事实」：图标 + 数值 + 悬停含义。RequestStatus 的指标行和 Process 的概括行共用。
export interface Fact { icon: Component; value: string; meaning: string }

export const FactLine = defineComponent({
  props: { facts: { type: Array, required: true } },
  setup: (props: { facts: Fact[] }) => () => h('span', { class: 'facts' },
    props.facts.map(item => h('span', { class: 'fact', title: item.meaning }, [h(Icon, { icon: item.icon, size: 14 }), item.value]))),
})

// 转圈：尺寸统一由 theme.css 的 --kima-progress-circular-flat-diameter 提供，这里不写 CSS。
export const Spin = defineComponent({
  props: { label: { type: String, required: true } },
  setup: (props: { label: string }) => () => h(KimaProgress, { class: 'spin', mode: 'circular', indeterminate: true, label: props.label }),
})

// 事实行与转圈的排版：只做行内 flex。
export const bitsStyle = `
.facts { display: inline-flex; align-items: center; gap: 10px; }
.fact { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.spin { --kima-progress-color: var(--text); --kima-progress-circular-thickness: 2px; }
`
