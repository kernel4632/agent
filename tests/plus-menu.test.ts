/* Plus 的 Escape 处理调用 M3e 菜单公开接口，并在关闭时恢复触发按钮焦点。 */
import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { compileSetup } from './vue-setup'

const runtime = await compileSetup(fileURLToPath(new URL('../mods/plus/frontend/Plus.vue', import.meta.url)))

test('Plus 菜单保留点击切换，Escape 关闭并恢复焦点', () => {
    const { state, unmount } = runtime.mount()
    const calls: string[] = []
    state.menu.value = {
        isOpen: true,
        toggle: (trigger: HTMLElement) => calls.push(`toggle:${trigger.id}`),
        hide: (restoreFocus: boolean) => calls.push(`hide:${restoreFocus}`),
    }
    const trigger = { id: 'plus-trigger' } as HTMLElement

    state.toggle({ currentTarget: trigger })
    const event = { key: 'Escape', preventDefault: () => calls.push('prevent') }
    state.close(event)

    expect(calls).toEqual(['toggle:plus-trigger', 'prevent', 'hide:true'])
    unmount()
})

test('M3e 菜单 outside-click 关闭后，Plus 同步 aria-expanded 状态', () => {
    const { state, unmount } = runtime.mount()
    state.menu.value = { isOpen: true }
    state.sync()
    expect(state.expanded.value).toBe(true)

    state.menu.value.isOpen = false
    state.sync()
    expect(state.expanded.value).toBe(false)
    unmount()
})
