/* 运行 App.vue 的真实滚动事件与 watcher，不复制滚动规则。 */
import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { compileSetup } from './vue-setup'

const runtime = await compileSetup(fileURLToPath(new URL('../frontend/src/App.vue', import.meta.url)))

test('消息滚动跟随底部，上翻暂停，回到最新恢复，80px 为边界', async () => {
    const globals = ['window', 'localStorage', 'ResizeObserver'].map(
        key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
    )
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
            innerWidth: 1200,
            innerHeight: 800,
            addEventListener() {},
            removeEventListener() {},
        },
    })
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } })
    Object.defineProperty(globalThis, 'ResizeObserver', {
        configurable: true,
        value: class {
            observe() {}
            disconnect() {}
        },
    })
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
        state.ui.sidebar.push({})
        expect(state.detailsOver.value).toBe(false)
        state.width.value = 1000
        expect(state.detailsOver.value).toBe(true)
        expect(state.navigationOver.value).toBe(false)
        state.width.value = 500
        expect(state.navigationOver.value).toBe(true)
        state.height.value = 400
        expect(state.short.value).toBe(true)
        expect(state.inputLimit.value).toBe(108)
        expect(state.inlineTabs.value).toBe(false)
        state.ui.tabs.push({})
        state.ui.sidebar.pop()
        state.width.value = 720
        state.height.value = 320
        expect(state.inlineTabs.value).toBe(true)
        state.width.value = 320
        state.height.value = 568
        expect(state.inlineTabs.value).toBe(false)
        state.ui.tabs.pop()
        state.ui.sidebar.push({})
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
        state.ui.sidebar.pop()
        unmount()
        runtime.chat.draft = ''
        for (const [key, descriptor] of globals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor)
            else Reflect.deleteProperty(globalThis, key)
        }
    }
})
