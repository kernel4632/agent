/*
纯展示的数字格式化：token 数和耗时。Stats、RequestStatus、Process 共用这一份口径，
避免各写各的渐渐漂移（同一个数一处显示 1.2M、另一处显示 1250000）。

调用示例：
    tokens(undefined)    // '无'——没报的用量不当 0
    tokens(1234)         // '1.2k'
    duration(940)        // '940ms'
    duration(84000)      // '1m24s'
*/

// token 数：千位以上折成 k / M，保留一位小数并去掉 .0；没报的显示「无」。
export function tokens(value?: number): string {
  if (value === undefined) return '无'
  if (value >= 1e6) return `${(value / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(value)
}

// 耗时：一秒内按毫秒，一分钟内按一位小数秒，更长按「分 + 秒」。
export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60000)}m${Math.round(ms % 60000 / 1000)}s`
}
