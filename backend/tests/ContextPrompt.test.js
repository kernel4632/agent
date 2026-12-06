/*
上下文与系统提示词两个设置扩展：字段表、取值收范围，以及配置怎样进到会话里。
- context：compactThreshold 与 context { head, beforeSummary, budget }，越界收进范围、空值回默认；
- prompt：config.system 写进 core 的会话配置，新会话和已打开的会话下一条请求都用新值。
用假模型验证 system 真的出现在请求里，不发网络请求。
*/

import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { dataDir, restoreHome, script } from './mock.js'
import { Agents } from '../features/Agents.js'
import { Models } from '../features/Models.js'
import { Store } from '../features/Store.js'
import { Extension } from '../features/Extension.js'
import { Loader } from '../features/Loader.js'
import { wire } from '../server.js'

const original = process.env.AGENT_HOME
const builtins = join(import.meta.dir, '../../extensions')
const undos = []

async function boot(model) {
    dataDir()
    wire()
    await Store.configure({ providers: [], models: { chat: 'mock/x', compact: '' }, loop: { idleRounds: 1 }, retryMaxTries: 0, requestTimeout: 15 })
    undos.push(Extension.patch(Models, 'resolve', () => () => ({ model, stream: false })))
    await Loader.start({ roots: [builtins] })
}

afterEach(async () => {
    try {
        for (const current of Agents.all()) current.agent.stop()
        await Promise.race([Promise.all(Agents.all().map(current => Agents.done(current.agent.id).catch(() => {}))), Bun.sleep(200)])
    } finally {
        for (const current of [...Agents.all()]) Agents.drop(current.agent.id)
        Loader.reset()
        for (const undo of undos.splice(0).reverse()) undo()
        restoreHome(original)
    }
})

describe('上下文设置', () => {
    test('登记四张字段，config 读取时补上默认值', async () => {
        await boot(script([{ text: 'ok' }]).model)
        const forms = /** @type {Array<{ id: string, fields: Array<{ key: string }> }>} */ (await Extension.invoke('settings.forms', {}))
        const context = forms.find(form => form.id === 'context')
        expect(context).toBeDefined()
        expect(context?.fields.map(field => field.key)).toEqual(['compactThreshold', 'context.head', 'context.beforeSummary', 'context.budget'])
        const config = await Store.config()
        expect(config.compactThreshold).toBe(0.8)                    // 没写过：core 的默认阈值
        expect(config.context).toEqual({ head: 0, beforeSummary: 10, budget: 0.3 })
    })

    test('越界收进范围，轮数取整，空值回默认；已打开的会话同步新值', async () => {
        await boot(script([{ text: 'ok' }]).model)
        await Extension.invoke('settings.set', { key: 'compactThreshold', value: 1.5 })
        await Extension.invoke('settings.set', { key: 'context.head', value: 3.7 })
        await Extension.invoke('settings.set', { key: 'context.beforeSummary', value: -2 })
        await Extension.invoke('settings.set', { key: 'context.budget', value: 0.456 })
        let config = await Store.config()
        expect(config.compactThreshold).toBe(0.99)                   // 夹到上限
        expect(config.context.head).toBe(4)                          // 轮数取整
        expect(config.context.beforeSummary).toBe(0)                 // 夹到下限
        expect(config.context.budget).toBe(0.46)                     // 比例留两位小数

        // 先打开的会话：configure 补丁把新值并进 agent.config，下一条请求直接生效。
        const { id } = await Extension.invoke('session.create', { title: '上下文' })
        await Agents.open(id)
        await Extension.invoke('settings.set', { key: 'context.head', value: 2 })
        expect(Agents.get(id)?.agent.config.context.head).toBe(2)

        // 新会话：open 时从 Store.config() 读到同一份。
        const second = await Agents.open('second')
        expect(second.agent.config.context.head).toBe(2)
        expect(second.agent.config.compactThreshold).toBe(0.99)

        // 非数字回默认值，不落 NaN。
        await Extension.invoke('settings.set', { key: 'context.budget', value: 'abc' })
        config = await Store.config()
        expect(config.context.budget).toBe(0.3)
    })
})

describe('系统提示词设置', () => {
    test('登记一行 textarea，保存后写进 config.system', async () => {
        await boot(script([{ text: 'ok' }]).model)
        const forms = /** @type {Array<{ id: string, fields: Array<{ key: string, type?: string }> }>} */ (await Extension.invoke('settings.forms', {}))
        const prompt = forms.find(form => form.id === 'prompt')
        expect(prompt?.fields[0]).toMatchObject({ key: 'system', type: 'textarea' })
        await Extension.invoke('settings.set', { key: 'system', value: '你是贾维斯。' })
        expect((await Store.config()).system).toBe('你是贾维斯。')
    })

    test('新会话请求带 system；已打开的会话改完下一条请求就用新值', async () => {
        const { model, calls } = script([{ text: '好' }, { text: '好' }])
        await boot(model)
        await Extension.invoke('settings.set', { key: 'system', value: '你叫贾维斯。' })
        const { id } = await Extension.invoke('session.create', { title: '提示词' })
        await Agents.open(id)
        await Agents.send(id, { input: '你好' })
        await Agents.done(id)
        expect(JSON.stringify(calls[0].prompt)).toContain('你叫贾维斯。')   // 新会话：open 时读到

        await Extension.invoke('settings.set', { key: 'system', value: '你叫星期五。' })
        expect(Agents.get(id)?.agent.config.system).toBe('你叫星期五。')   // 活会话：configure 直接并进 config
        await Agents.send(id, { input: '再说一次' })
        await Agents.done(id)
        const last = calls.at(-1)
        expect(JSON.stringify(last?.prompt)).toContain('你叫星期五。')
        expect(JSON.stringify(last?.prompt)).not.toContain('你叫贾维斯。')
    })
})
