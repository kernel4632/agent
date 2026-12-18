/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}

// 启动器给的模组清单：开着的模组，按加载顺序；config 是模组 config.ts 的默认导出（没有就是 undefined）。
declare module 'virtual:mods' {
  export const mods: { name: string, config?: any }[]
}
