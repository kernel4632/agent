import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { compileSetup } from './vue-setup'

const runtime = await compileSetup(fileURLToPath(new URL('../mods/settings/frontend/Field.vue', import.meta.url)))

test('真实设置字段保留显式 false，关闭开关后仍保存 false', () => {
    const values = runtime.reactive({ enabled: false })
    const { state, unmount } = runtime.mount({
        name: 'enabled',
        field: { type: 'boolean', default: true },
        values,
        root: values,
    })
    try {
        expect(state.value.value).toBe(false)
        state.value.value = true
        state.value.value = false
        expect(values.enabled).toBe(false)
        expect(JSON.parse(JSON.stringify(values))).toEqual({ enabled: false })
    } finally {
        unmount()
    }
})

test('真实设置字段仅 undefined 使用默认值，显示默认值不修改草稿', () => {
    const values = runtime.reactive({})
    const { state, unmount } = runtime.mount({
        name: 'value',
        field: { type: 'string', default: '默认' },
        values,
        root: values,
    })
    try {
        expect(state.value.value).toBe('默认')
        expect(Object.hasOwn(values, 'value')).toBe(false)
        for (const value of [false, null, 0, '']) {
            values.value = value
            expect(state.value.value).toBe(value)
        }
        state.value.value = undefined
        expect(Object.hasOwn(values, 'value')).toBe(false)
        expect(state.value.value).toBe('默认')
    } finally {
        unmount()
    }
})
