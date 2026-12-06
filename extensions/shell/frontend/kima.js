/*
shell 前端共用的 kima 取件与圆形图标钮：kima 组件登记在宿主 app 上，按名字 resolveDynamicComponent 取
（同 settings/frontend/ui.js 的套路）；Bar.vue / Chat.vue 都用这个圆钮，各自再按需传 on / soft。

圆钮的软底（当前页、+ 新会话）走应用自己的 --soft-strong / --soft-hover，
不去覆写 kima 的按钮背景规则（那要拼它的 scoped 特异性，压不过还会误导后来的人），
而是换掉 tonal 肤消费的几个变量——和 settings 的 danger 按钮同一个手法。
*/

import { defineComponent, h, resolveDynamicComponent } from 'vue'

/** @param {string} name */
export const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 软底圆钮的变量映射，由 shell 的 index.js 用 app.style 挂一次。
export const roundCss = `
.round--soft {
  --kima-color-primary: var(--text);             /* 图标色：软底上要清楚，用正文色 */
  --kima-color-primary-soft: var(--soft-strong); /* 常亮底：应用统一的软底，不是 kima 的 wash */
  --kima-color-wash-active: var(--soft-hover);   /* 悬停：比常亮底再深一档 */
  --kima-color-wash-selected: var(--soft-hover); /* 按下：保持同一档，不再变浅 */
}
`

// 圆形图标钮：kima 按钮的 icon-only 形态；on / soft 时挂 .round--soft（实心软底），否则透明。
export const Round = defineComponent({
    props: { on: Boolean, soft: Boolean, label: String },
    setup: (props, { slots }) => () => h(kima('KimaButton'), {
        class: ['round', { 'round--soft': props.on || props.soft }],
        variant: props.on || props.soft ? 'tonal' : 'standard',
        iconOnly: true,
        label: props.label,
    }, () => slots.default?.()),
})
