/*
shell 前端共用的 kima 取件与圆形图标钮：kima 组件登记在宿主 app 上，按名字 resolveDynamicComponent 取
（同 settings/frontend/ui.js 的套路）；Bar.vue / Chat.vue 都用这个圆钮，各自再按需传 on / soft。
*/

import { defineComponent, h, resolveDynamicComponent } from 'vue'

/** @param {string} name */
export const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 圆形图标钮：kima 按钮的 icon-only 形态；on / soft 时换 tonal 底（当前页 / 软底）。
export const Round = defineComponent({
    props: { on: Boolean, soft: Boolean, label: String },
    setup: (props, { slots }) => () => h(kima('KimaButton'), {
        variant: props.on || props.soft ? 'tonal' : 'standard',
        iconOnly: true,
        label: props.label,
    }, () => slots.default?.()),
})
