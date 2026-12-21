/*
SSE 客户端：用 fetch + ReadableStream 读 /api/events，浏览器和 Bun 都能跑（EventSource 只有浏览器有，Bun 没有）。
每条事件解析成 { id, event, data } 回调出去；id 记下来，断了过一秒带上它重连，后端只补发漏掉的。

    import { subscribe } from 'frontend/sse'
    const sub = subscribe('http://127.0.0.1:3000', msg => { ... })
    sub.close()                                                        // 不再重连，关掉这条连接
*/

export interface SSEMessage {
    id: string
    event: string // 默认 'message'；snapshot 和模组自定义事件各有自己的名字
    data: string
}

export function subscribe(base: string, onMessage: (msg: SSEMessage) => void) {
    let last = '' // 最后收到的编号；重连时带上，后端从它之后补发
    let closed = false
    let controller: AbortController | null = null

    const connect = async () => {
        controller = new AbortController()
        // 重连带标准 Last-Event-ID 请求头（SSE 规范），后端从它之后补发。
        const response = await fetch(`${base}/api/events`, {
            signal: controller.signal,
            headers: last ? { 'Last-Event-ID': last } : undefined,
        })
        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value)
            // 事件之间空行分隔；最后可能是不完整的半截，留到下一个 chunk。
            const blocks = buffer.split('\n\n')
            buffer = blocks.pop()!
            for (const block of blocks) {
                const msg = parseBlock(block)
                if (!msg) continue
                if (msg.id) last = msg.id
                onMessage(msg)
            }
        }
        if (!closed) reconnect() // 流正常结束（连接被关）：重连
    }

    const reconnect = () => {
        if (closed) return
        setTimeout(() => connect().catch(() => reconnect()), 1000)
    }

    connect().catch(() => {
        if (!closed) reconnect() // 连不上（后端还没起）：过一秒重试
    })

    return {
        close: () => {
            closed = true
            controller?.abort()
        },
    }
}

// 解析一个事件块：每行 字段: 值，id / event / data；data 可多行，用换行接起来。
function parseBlock(block: string): SSEMessage | null {
    let id = ''
    let event = 'message'
    const data: string[] = []
    for (const line of block.split('\n')) {
        if (!line || line.startsWith(':')) continue // 空行或注释
        const colon = line.indexOf(':')
        const field = line.slice(0, colon)
        let value = line.slice(colon + 1)
        if (value.startsWith(' ')) value = value.slice(1) // SSE 规定去掉值的一个前导空格
        if (field === 'id') id = value
        else if (field === 'event') event = value
        else if (field === 'data') data.push(value)
    }
    return data.length ? { id, event, data: data.join('\n') } : null
}
