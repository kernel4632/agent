/* 编译真实 Vue setup，挂到只渲染空节点的内存 renderer。供设置与滚动测试调用。 */
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const frontendRequire = createRequire(new URL('../frontend/package.json', import.meta.url))
const { compileScript, parse } = frontendRequire('vue/compiler-sfc')
const appPath = fileURLToPath(new URL('../frontend/src/app.ts', import.meta.url))

export async function compileSetup(componentPath: string) {
    const build = await Bun.build({
        entrypoints: [componentPath],
        target: 'bun',
        plugins: [
            {
                name: 'vue-setup-test',
                setup(builder) {
                    builder.onResolve({ filter: /^vue$/ }, () => ({ path: frontendRequire.resolve('vue') }))
                    builder.onResolve({ filter: /^(@kernel4632\/kima|@m3e\/web\/|\.\/(Fields|List)\.vue)/ }, () => ({
                        path: 'controls',
                        namespace: 'test-controls',
                    }))
                    builder.onLoad({ filter: /.*/, namespace: 'test-controls' }, () => ({
                        contents:
                            'export default {}; export const KimaChoice = {}, KimaInput = {}, KimaButton = {}, KimaIcon = {}; export function applyKimaTheme() {}',
                        loader: 'js',
                    }))
                    builder.onLoad({ filter: /\.vue$/ }, async ({ path }) => ({
                        contents:
                            compileScript(parse(await readFile(path, 'utf8')).descriptor, { id: 'setup-test' })
                                .content +
                            `\nexport { createRenderer, h, nextTick, reactive } from 'vue';` +
                            `\nexport { chat } from ${JSON.stringify(appPath)};`,
                        loader: 'ts',
                        resolveDir: dirname(path),
                    }))
                },
            },
        ],
    })
    if (!build.success) throw new AggregateError(build.logs, 'Vue setup 测试编译失败')
    const runtime = await import(
        `data:text/javascript;base64,${Buffer.from(await build.outputs[0].text()).toString('base64')}`
    )
    return {
        ...runtime,
        mount(props = {}) {
            let state: any
            // 不渲染模板，只让真实 setup 拥有组件作用域、生命周期与 watcher 清理。
            const renderer = runtime.createRenderer({
                createComment: () => ({}),
                insert() {},
                remove() {},
                parentNode: () => null,
                nextSibling: () => null,
            })
            const root = {}
            renderer.render(
                runtime.h({
                    setup() {
                        state = runtime.default.setup(props, { expose() {} })
                        return () => null
                    },
                }),
                root,
            )
            return { state, unmount: () => renderer.render(null, root) }
        },
    }
}
