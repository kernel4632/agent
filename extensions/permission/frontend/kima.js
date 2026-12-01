/*
权限前端共用的 kima 取件：kima 组件登记在宿主 app 上，按名字 resolveDynamicComponent 取（同 settings/frontend/ui.js 的套路）。
Ask.vue 的确认条按钮和 Rules.vue 的规则行控件各自再包一层，这里只放取件这一件事。
*/

import { resolveDynamicComponent } from 'vue'

/** @param {string} name */
export const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))
