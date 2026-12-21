/* 运行 App.vue 的真实滚动事件与 watcher，不复制滚动规则。 */
import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { compileSetup } from './vue-setup'

const runtime = await compileSetup(fileURLToPath(new URL('../frontend/src/App.vue', import.meta.url)))

test('消息滚动跟随底部，上翻暂停，回到最新恢复，80px 为边界', async () => {
    const globals = ['window', 'localStorage'].map(
        key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
    )
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
            matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
            addEventListener() {},
            removeEventListener() {},
        },
    })
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } })
    const { state, unmount } = runtime.mount()
    let calls = 0
    const element = {
        scrollHeight: 1000,
        clientHeight: 200,
        scrollTop: 800,
        scrollTo({ top }: { top: number }) {
            calls++
            expect(top).toBe(element.scrollHeight)
        },
    }
    state.list.value = element
    const update = async () => {
        runtime.chat.draft += '正文'
        await runtime.nextTick()
        await runtime.nextTick()
    }
    try {
        state.onScroll({ target: element })
        await update()
        expect(calls).toBe(1)
        element.scrollTop = 600
        state.onScroll({ target: element })
        expect(state.following.value).toBe(false)
        await update()
        expect(calls).toBe(1)
        state.scrollToLatest()
        expect(state.following.value).toBe(true)
        await update()
        expect(calls).toBe(3)
        for (const [distance, follows] of [
            [79, true],
            [80, false],
            [81, false],
        ] as const) {
            element.scrollTop = 800 - distance
            state.onScroll({ target: element })
            expect(state.following.value).toBe(follows)
            const before = calls
            await update()
            expect(calls).toBe(before + Number(follows))
        }
    } finally {
        unmount()
        runtime.chat.draft = ''
        for (const [key, descriptor] of globals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor)
            else Reflect.deleteProperty(globalThis, key)
        }
    }
})
