/*
TUI 构建与开发：vue-termui 的 Vite 插件编译 SFC、注册终端 host 标签，打成单文件 node ESM（dist/main.js）。
load/run.ts（启动器）的 tui 模式调 buildTui()；tui-dev 模式调 devTui()——Vite 开发服务器 + 终端内 HMR，
改 SFC 界面立刻更新，不用重新构建。入口、产物名、@opentui/core / node 内置模块的 external 都由插件提供。

tuiModsPlugin 把各模组 tui/index.ts 的 import prepend 到入口 main.ts 前面（构建期）：模组在 import 时
往 tui 槽位 push 组件，排在最前保证挂载前槽位已填好——和网页构建的 /@mods（load/web.ts）一个套路。
*/
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { entry, mods, root, slash } from '../../load/mods'

// vue-termui 装在 cli/node_modules；从 cli 解析出它的绝对入口。
// vue 和 vue-termui 都别名到它：frontend 的 chat（reactive）和 App.vue 的 computed 因此共用一份
// @vue/runtime-core，响应式才不会裂成两份（否则 chat 更新触发不了 App.vue 的 computed）。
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

// 构建和开发共用的配置：同一套插件、同一份别名。
async function tuiVite() {
    const vueTermui = (await import('vue-termui/vite')).default
    return {
        root: join(root, 'cli', 'tui'),
        plugins: [vueTermui(), tuiModsPlugin()],
        logLevel: 'warn' as const,
        resolve: { alias: { vue: vueTermuiEntry, 'vue-termui': vueTermuiEntry } },
    }
}

export async function buildTui() {
    const { build } = await import('vite')
    await build({
        ...(await tuiVite()),
        // ssr：保留 process.env（base.ts 读 AGENT_BASE），node: 内置模块由插件 external。
        // SFC 仍编成客户端 render 函数（vue-termui 插件强制），不是 SSR 的字符串渲染。
        build: { ssr: true, outDir: 'dist', emptyOutDir: true },
    })
}

// 开发模式：Vite 开发服务器在进程内拉起 TUI（vue-termui 插件的 dev 钩子），SFC 热更新不用重启。
// base 是后端地址：base.ts 在模块加载时读 AGENT_BASE，必须在启动前设好。
export async function devTui(base: string) {
    const { createServer } = await import('vite')
    process.env.AGENT_BASE = base
    const vite = await createServer({
        ...(await tuiVite()),
        server: { port: 0 }, // TUI 渲染在终端里，开发服务器端口只是个壳，0 自动挑空闲的
    })
    await vite.listen()
}
