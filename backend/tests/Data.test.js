/*
数据管理扩展：脱敏导出、导入保留同名供应商密钥、非法 JSON 拒绝。
只启动内置扩展、用临时 AGENT_HOME，不连模型、不发网络请求。
*/
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { dataDir, restoreHome } from './mock.js'
import { Agents } from '../features/Agents.js'
import { Extension } from '../features/Extension.js'
import { Loader } from '../features/Loader.js'
import { Store } from '../features/Store.js'
import { wire } from '../server.js'

const original = process.env.AGENT_HOME
const builtins = join(import.meta.dir, '../../extensions')

async function boot() {
    wire()
    await Loader.start({ roots: [builtins] })
    await Store.configure({
        providers: [
            { name: 'relay', baseURL: 'https://relay.example/v1', apiKey: 'sk-secret', models: [{ id: 'glm', name: 'GLM' }] },
            { name: 'backup', baseURL: 'https://backup.example/v1', apiKey: 'sk-backup', models: [] },
        ],
        models: { chat: 'relay/glm', compact: '' },
    })
}

afterEach(() => {
    for (const current of Agents.all()) Agents.drop(current.agent.id)
    Loader.reset()
    restoreHome(original)
})

describe('数据管理', () => {
    test('导出默认脱敏，secrets=true 带明文密钥', async () => {
        dataDir()
        await boot()
        const masked = await Extension.invoke('data.export', {})
        expect(masked.providers[0].apiKey).toBe('••••••')
        expect(masked.providers[0].apiKey).not.toBe('sk-secret')
        expect(masked.providers[1].apiKey).toBe('••••••')
        expect(masked.providers[0].baseURL).toBe('https://relay.example/v1')

        const full = await Extension.invoke('data.export', { secrets: true })
        expect(full.providers[0].apiKey).toBe('sk-secret')
        expect(full.models.chat).toBe('relay/glm')
    })

    test('导入脱敏文件保留同名供应商已有的密钥', async () => {
        dataDir()
        await boot()
        const exported = await Extension.invoke('data.export', {})
        // 导入文件里改一点别的字段，确认整份替换生效；密钥还是占位符。
        exported.appearance = { theme: 'dark' }
        await Extension.invoke('data.import', { config: exported })
        const config = await Store.config()
        expect(config.appearance.theme).toBe('dark')
        expect(config.providers.find(provider => provider.name === 'relay').apiKey).toBe('sk-secret')
        expect(config.providers.find(provider => provider.name === 'backup').apiKey).toBe('sk-backup')
    })

    test('导入完整文件的密钥原样写入，非法 JSON 报 400', async () => {
        dataDir()
        await boot()
        const full = await Extension.invoke('data.export', { secrets: true })
        full.providers[0].apiKey = 'sk-new'
        await Extension.invoke('data.import', { config: full })
        expect((await Store.config()).providers[0].apiKey).toBe('sk-new')

        for (const bad of [null, [], 'text', 42]) {
            const error = await Extension.invoke('data.import', { config: bad }).catch(item => item)
            expect(error.message).toContain('JSON 对象')
            expect(error.status).toBe(400)
        }
        expect((await Store.config()).providers[0].apiKey).toBe('sk-new')   // 失败的导入不动现有配置
    })

    test('data.meta 给出数据目录和 config.json 的路径', async () => {
        const dir = dataDir()
        await boot()
        const meta = await Extension.invoke('data.meta', {})
        expect(meta.home).toBe(dir)
        expect(meta.path).toBe(join(dir, 'config.json'))
    })
})
