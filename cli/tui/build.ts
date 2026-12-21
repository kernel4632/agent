/*
TUI 构建：vue-termui 的 Vite 插件编译 SFC、注册终端 host 标签，打成单文件 node ESM（dist/main.js）。
load/run.ts（启动器）的 tui 模式调它。@opentui/core 是原生渲染器（FFI），不打进包，运行时从 node_modules 加载。

tuiModsPlugin 生成 /@tui-mods 虚拟模块（main.ts 第一行 import 它）：按加载顺序 import 各模组的 tui/index.ts，
模组往 tui 槽位 push 组件——和网页构建的 /@mods（load/web.ts）一个套路。
*/
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { entry, mods, root, slash } from '../../load/mods'

// vue-termui 装在 cli/node_modules；从 cli 解析出它的绝对入口，供 vue / vue-termui 别名用。
const vueTermuiEntry = createRequire(join(root, 'cli', 'package.json')).resolve('vue-termui')

function tuiModsPlugin(): Plugin {
    return {
        name: 'tui-mods',
        // 把各模组 tui/index.ts 的 import prepend 到入口 main.ts 代码前面：模组在 import 时往 tui 槽位 push 组件。
        // 构建期注入，main.ts 源码里没有虚拟模块说明符，vue-tsc 不用额外类型声明。
        transform(code, id) {
            if (!id.replaceAll('\\', '/').endsWith('/src/main.ts')) return
            const imports = mods()
                .map(mod => entry(join(mod.dir, 'tui'), 'index'))
                .filter((file): file is string => !!file)
                .map(file => `import ${JSON.stringify(slash(file))}`)
                .join('\n')
            return imports ? imports + '\n' + code : code
        },
    }
}

export async function buildTui() {
    const vueTermui = (await import('vue-termui/vite')).default
    const { build } = await import('vite')
    await build({
        root: join(root, 'cli', 'tui'),
        plugins: [vueTermui(), tuiModsPlugin()],
        logLevel: 'warn',
        // 浏览器构建默认把 process.env 换成 {}，AGENT_BASE 就读不到了；define 回 process.env 本身，Bun 里有真的。
        define: { 'process.env': 'process.env' },
        resolve: {
            // vue-termui 装在 cli/node_modules；从 cli 解析出它的绝对入口供别名用。
            // vue 和 vue-termui 都别名到它：frontend 的 chat（reactive）和 App.vue 的 computed 因此是同一份打包进产物的
            // vue-termui，共用一个 @vue/runtime-core，响应式才不会裂成两份。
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
