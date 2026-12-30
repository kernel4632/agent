/*
网页构建配置：Vite 配置和模组插件，run.ts 用它（web / serve 模式构建，dev 模式起开发服务器）。

    import { viteConfig } from './web'
    const { build } = await import('vite')
    await build(await viteConfig())                                // 构建到 frontend/dist

模组插件往网页注入一个 /@mods 脚本（排在前端自己的入口 /src/main.ts 前面）：先 import frontend 的 app.ts 命名空间，
再按加载顺序 import 每个模组的 frontend/index.ts 并调用它导出的 setup(frontend)。被关掉的模组不在里面。
*/

import { join } from 'node:path'
import type { Plugin } from 'vite'
import { entry, mods, root, slash } from './mods'

// 模组插件：生成 /@mods 虚拟脚本，并把它注入网页 head（order: pre，Vite 才会把它一起打包）。
function modsPlugin(): Plugin {
    const scripts = '/@mods'
    return {
        name: 'mods',
        resolveId: source => (source === scripts ? scripts : undefined),
        load(source) {
            if (source !== scripts) return
            const lines = [
                `import * as frontend from ${JSON.stringify(slash(join(root, 'frontend', 'src', 'app.ts')))}`,
            ]
            for (const mod of mods()) {
                const file = entry(join(mod.dir, 'frontend'), 'index')
                if (!file) continue
                const name = `mod_${mod.name.replaceAll(/\W/g, '_')}`
                lines.push(`import * as ${name} from ${JSON.stringify(slash(file))}`)
                lines.push(`${name}.setup(frontend)`)
            }
            return lines.join('\n')
        },
        transformIndexHtml: {
            order: 'pre',
            handler: () => [{ tag: 'script', attrs: { type: 'module', src: scripts }, injectTo: 'head' }],
        },
    }
}

export async function viteConfig() {
    const vue = (await import('@vitejs/plugin-vue')).default
    return {
        root: join(root, 'frontend'), // 前端工程根目录
        // m3 前缀的标签（m3e-theme 等）是 Lit web components，Vue 不当组件编译，原样当自定义元素渲染。
        plugins: [
            vue({ template: { compilerOptions: { isCustomElement: tag => tag.startsWith('m3') } } }),
            modsPlugin(),
        ],
        resolve: { dedupe: ['vue'] },
        logLevel: 'warn' as const,
    }
}
