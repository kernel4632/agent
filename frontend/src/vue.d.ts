/*
让 TypeScript 认识 .vue 文件：默认导出是一个组件。
*/

/// <reference types="vite/client" />

declare module '*.vue' {
    import type { DefineComponent } from 'vue'
    const component: DefineComponent
    export default component
}
