/*
TUI 构建：vue-termui 的 Vite 插件编译 SFC、注册终端 host 标签，打成单文件 node ESM（dist/main.js）。
load/run.ts（启动器）的 tui 模式调它。@opentui/core 是原生渲染器（FFI），不打进包，运行时从 node_modules 加载。
*/
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { root } from '../../load/mods'

export async function buildTui() {
    const vueTermui = (await import('vue-termui/vite')).default
    const { build } = await import('vite')
    // vue-termui 装在 cli/node_modules；从 cli 解析出它的绝对入口，供别名用。
    const vueTermuiEntry = createRequire(join(root, 'cli', 'package.json')).resolve('vue-termui')
    await build({
        root: join(root, 'cli', 'tui'),
        plugins: [vueTermui()],
        logLevel: 'warn',
        // 浏览器构建默认把 process.env 换成 {}，AGENT_BASE 就读不到了；define 回 process.env 本身，Bun 里有真的。
        define: { 'process.env': 'process.env' },
        resolve: {
            // frontend 的 chat 用 vue 的 reactive，TUI 用 vue-termui（@vue/runtime-core）。
            // vue 和 vue-termui 都别名到 vue-termui 的绝对入口：frontend 和 App.vue 因此是同一份打包进产物的 vue-termui，
            // 共用一个 @vue/runtime-core，响应式才不会裂成两份（否则 chat 更新触发不了 App.vue 的 computed）。
            alias: { vue: vueTermuiEntry, 'vue-termui': vueTermuiEntry },
        },
        build: {
            // TUI 跑在 node/Bun 上，backend/config 要真的 node:fs/os/path；SSR 目标才不把 node: 外部化成浏览器 stub。
            ssr: true,
            outDir: 'dist',
            emptyOutDir: true,
            rollupOptions: {
                input: join(root, 'cli', 'tui', 'src', 'main.ts'),
                output: { entryFileNames: 'main.js' },
                // @opentui/core 是原生渲染器（FFI），不打进包，运行时由 Bun 从 node_modules 加载。
                external: id => id === '@opentui/core' || id.startsWith('@opentui/core/'),
            },
        },
    })
}
