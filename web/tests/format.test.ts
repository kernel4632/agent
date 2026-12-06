import { describe, expect, test } from 'bun:test'
import { duration, tokens } from '../src/format'

describe('format', () => {
  test('tokens：没报是「无」，千位折 k，百万折 M，一位小数去掉 .0', () => {
    expect(tokens(undefined)).toBe('无')
    expect(tokens(567)).toBe('567')
    expect(tokens(1000)).toBe('1k')
    expect(tokens(1234)).toBe('1.2k')
    expect(tokens(1250000)).toBe('1.3M')
  })

  test('duration：一秒内毫秒，一分钟内一位小数秒，更长分 + 秒', () => {
    expect(duration(940)).toBe('940ms')
    expect(duration(1560)).toBe('1.6s')
    expect(duration(60000)).toBe('1m0s')
    expect(duration(84000)).toBe('1m24s')
  })
})
