/*
网页构建配置：Vite 配置和模组插件，run.ts 用它（web / serve 模式构建，dev 模式起开发服务器）。

    import { viteConfig } from './web'
    const { build } = await import('vite')
    await build(await viteConfig())                                // 构建到 frontend/dist

模组插件往网页注入一个 /@mods 脚本（排在前端自己的入口 /src/main.ts 前面）：
先 import 前端的 settings 数组，再按加载顺序 import 每个模组的 frontend/index.ts；
有 config.ts 的模组同时 import 它，然后 settings.push({ name: 模组名, section: config 默认导出 })，
设置页照着这个数组画分组。被关掉的模组不在里面。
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
            // 第一条 import settings（设置页分组数组），之后按加载顺序是各模组的前端和设置项说明。
            const imports = [
                `import { settings } from ${JSON.stringify(slash(join(root, 'frontend', 'src', 'app.ts')))}`,
            ]
            const pushes: string[] = []
            for (const [index, mod] of mods().entries()) {
                const frontend = entry(join(mod.dir, 'frontend'), 'index')
                if (frontend) imports.push(`import ${JSON.stringify(slash(frontend))}`) // 模组直接改前端
                const config = entry(mod.dir, 'config')
                if (config) {
                    imports.push(`import config${index} from ${JSON.stringify(slash(config))}`)
                    pushes.push(`settings.push({ name: ${JSON.stringify(mod.name)}, section: config${index} })`) // 填进设置页分组
                }
            }
            return `${imports.join('\n')}\n${pushes.join('\n')}` // import 都在前，push 都在后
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
