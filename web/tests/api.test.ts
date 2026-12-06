/*
API.post 的失败语义：后端把原因放在 { error } 里，要原样抛给界面显示，而不是只报状态码。
*/

import { describe, expect, spyOn, test } from 'bun:test'
import { API } from '../src/api'

describe('API 失败', () => {
  test('HTTP 错误时抛出后端 { error } 里的原因', async () => {
    const spy = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: '未配置模型' }), { status: 400 }))
    await expect(API.op('settings.get')).rejects.toThrow('未配置模型')
    spy.mockRestore()
  })

  test('响应不是 JSON 时退回「路径 + 状态码」', async () => {
    const spy = spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }))
    await expect(API.op('settings.get')).rejects.toThrow('/api/op/settings.get 502')
    spy.mockRestore()
  })
})
