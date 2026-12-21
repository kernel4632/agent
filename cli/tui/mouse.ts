/*
鼠标：vue-tui 把鼠标撤出了核心（ScrollBox 明说输入策略归应用），所以自己解析 SGR 序列。
挂载时往 stdout 写 ?1000h（报告按下/松开/滚轮）+ ?1006h（SGR：坐标直接在序列里），卸载时还原。
序列格式：ESC [ < 按键 ; 列 ; 行 M（按下/滚轮）或 m（松开）。滚轮按键 64（上）/ 65（下），左键按下是 0。
键盘字节和鼠标字节走同一个 stdin：本模块只从里面抽鼠标序列，其余的留给 useInput，两边互不影响。
*/
import { useStdin } from '@vue-tui/runtime'
import { onScopeDispose } from 'vue'

export interface MouseInfo {
    kind: 'wheel-up' | 'wheel-down' | 'click'
    col: number
    row: number
}

// 从 buffer 里抽出所有完整的 SGR 序列。返回事件，和剩下的 buffer（跨 chunk 的半截序列要留下）。
export function parse(buffer: string): { events: MouseInfo[]; rest: string } {
    const events: MouseInfo[] = []
    const pattern = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g
    let consumed = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(buffer))) {
        const button = Number(match[1])
        const col = Number(match[2])
        const row = Number(match[3])
        if (button === 64) events.push({ kind: 'wheel-up', col, row })
        else if (button === 65) events.push({ kind: 'wheel-down', col, row })
        else if (button === 0 && match[4] === 'M') events.push({ kind: 'click', col, row })
        consumed = pattern.lastIndex
    }
    // 已解析的丢掉；剩下的只从最后一个 ESC 起保留（可能是半截序列），键盘字节不关我们事。
    const tail = buffer.slice(consumed)
    const start = tail.lastIndexOf('\x1b')
    return { events, rest: start === -1 ? '' : tail.slice(start) }
}

// 在组件作用域里开鼠标追踪：组件卸载时自动关。
export function useMouse(onEvent: (event: MouseInfo) => void) {
    const { stdin } = useStdin()
    process.stdout.write('\x1b[?1000h\x1b[?1006h')
    let buffer = ''
    const onData = (chunk: Uint8Array | string) => {
        const { events, rest } = parse(buffer + chunk.toString())
        buffer = rest
        for (const event of events) onEvent(event)
    }
    stdin.on('data', onData)
    onScopeDispose(() => {
        stdin.off('data', onData)
        process.stdout.write('\x1b[?1000l\x1b[?1006l')
    })
}
