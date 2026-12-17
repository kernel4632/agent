/*
时钟模组：示范一个模组同时改后端和前端，并带自己的设置（config.ts）。
- 给模型加一个查时间的工具 now
- 每次问模型之前，告诉模型现在几点（包住 app.onEvent）
- 加一个接口 GET /api/clock，网页顶栏用它显示服务器时间
*/

import { app } from 'backend'
import dayjs from 'dayjs'

const now = () => dayjs().format('YYYY-MM-DD HH:mm:ss')

app.tools.push({
    name: 'now',
    description: '查询现在的日期和时间',
    parameters: { type: 'object', properties: {} },
    run: () => now(),
})

app.http.get('/api/clock', () => ({ now: Date.now() }))

const onEvent = app.onEvent
app.onEvent = event => {
    if (event.type === 'before-ask') event.inject(`现在是 ${now()}。`)
    return onEvent(event)
}
