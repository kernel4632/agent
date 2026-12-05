/*
kima 0.29.0 未随包发布类型；这里给 web 本体和类型检查一份最小声明。
组件实现在 dist/kima.js（Vue 单文件编译产物），props 以各组件为准，扩展前端按字符串组件名使用、不经手类型。
*/

declare module '@kernel4632/kima' {
  import type { Component } from 'vue'
  export const componentNames: string[]
  export const KimaMorph: Component
  export const KimaBadge: Component
  export const KimaBreadcrumb: Component
  export const KimaBreadcrumbItem: Component
  export const KimaButton: Component
  export const KimaCheckbox: Component
  export const KimaCollapsible: Component
  export const KimaCombobox: Component
  export const KimaDialog: Component
  export const KimaDivider: Component
  export const KimaFab: Component
  export const KimaFabMenu: Component
  export const KimaIcon: Component
  export const KimaImage: Component
  export const KimaListItem: Component
  export const KimaLoadingIndicator: Component
  export const KimaMenu: Component
  export const KimaMorphField: Component
  export const KimaNavItem: Component
  export const KimaPopover: Component
  export const KimaProgress: Component
  export const KimaRadioGroup: Component
  export const KimaSelect: Component
  export const KimaShape: Component
  export const KimaSkeleton: Component
  export const KimaSlider: Component
  export const KimaSnackbar: Component
  export const KimaSplitButton: Component
  export const KimaSwitch: Component
  export const KimaTable: Component
  export const KimaTabs: Component
  export const KimaTextarea: Component
  export const KimaTooltip: Component
  export const KimaTree: Component
}
