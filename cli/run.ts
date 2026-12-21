/*
一次性 CLI：发一条消息，把回复流式打到 stdout，退出。load/run.ts 的 run 模式用它。

    runOnce('几点了', 'http://127.0.0.1:3000')    // 返回退出码：0 正常结束，1 出错

只有助手的文字进 stdout（方便管道接别的命令）；错误和提示进 stderr。
SSE 用 frontend/sse 的 subscribe（fetch + ReadableStream，Bun 里没有 EventSource）。
*/
import { subscribe } from 'frontend/sse'

export async function runOnce(text: string, base: string): Promise<number> {
    // 和网页同一套推送协议：第一次连上的 snapshot 用不上（只要这一次回答的增量），answer / error 就算结束。
    const finished = new Promise<number>(resolve => {
        const sub = subscribe(base, msg => {
            if (msg.event === 'snapshot') return
            const data = JSON.parse(msg.data)
            if (data.type === 'text-delta' && !data.compact) process.stdout.write(data.text)
            else if (data.type === 'message') process.stdout.write('\n')
            else if (data.type === 'answer') {
                resolve(0)
                sub.close()
            } else if (data.type === 'error') {
                process.stderr.write(`${data.error.message}\n`)
                resolve(1)
                sub.close()
            }
        })
    })
    const response = await fetch(`${base}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
    })
    if (!response.ok) {
        process.stderr.write(`发送失败（${response.status}）\n`)
        return 1
    }
    return finished
}
