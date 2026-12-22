/*
网页构建配置：Vite 配置和模组插件，run.ts 用它（web / serve 模式构建，dev 模式起开发服务器）。

    import { viteConfig } from './web'
    const { build } = await import('vite')
    await build(await viteConfig())                                // 构建到 frontend/dist

模组插件往网页注入一个 /@mods 脚本（排在前端自己的入口 /src/main.ts 前面），按加载顺序 import 每个模组的 frontend/index.ts。
被关掉的模组不在里面。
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
            const imports: string[] = []
            for (const mod of mods()) {
                const frontend = entry(join(mod.dir, 'frontend'), 'index')
                if (frontend) imports.push(`import ${JSON.stringify(slash(frontend))}`)
            }
            return imports.join('\n')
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
