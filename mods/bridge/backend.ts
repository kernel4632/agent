/*
跨语言桥：起一个子进程，用 JSON 行通信，重活用任何语言写都行。

模组里这样用（backend.ts）：
    import { spawn } from 'mod-bridge'
    const { call, kill } = spawn(['python', 'main.py'], import.meta.dir)   // 起子进程，cwd 是传的目录
    const weather = await call('forecast', { city: '杭州' })               // 调子进程里的函数，拿返回值
    kill()                                                                 // 不要这个子进程了；宿主进程退出时也会自动带上它

子进程侧要做的事：从 stdin 每行读一个 JSON { id, name, args }，算完往 stdout 写一行：
    { id, value }   成功，value 是返回值
    { id, error }   失败，error 是错误文字
桥只认 JSON 行，所以子进程用任何语言写都行（Python / Go / Rust……）。

实测的坑（Bun 1.4.5 + Windows）：一次桥调用成功返回后，用 expect(p).rejects 接下一次会拒绝的调用会挂住——
父进程读不到子进程 stdout 的第二条回应，promise 永远不 settle；bun test 和普通 bun run 都挂，
与子进程写完是否退出无关。用 .catch / .then 接就正常。
*/

import { spawn as spawnProcess, type ChildProcess } from 'node:child_process'

// 起过的所有子进程：宿主进程退出时把他们都带上，别留孤儿。exit 监听器只注册一次，多次 spawn 也不会监听器超限。
const children = new Set<ChildProcess>()
process.on('exit', () => {
    for (const child of children) child.kill()
})

export function spawn(command: string[], cwd: string) {
    // node 的 spawn 签名是 (命令, 参数数组, 选项)：命令和参数拆开传，cwd 是传的目录。
    const child = spawnProcess(command[0], command.slice(1), { cwd, stdio: ['pipe', 'pipe', 'inherit'] }) // stderr 直接透出来，别让报错看不见
    children.add(child)
    let id = 0
    let buffer = ''
    const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>()
    // stdout 按行缓冲：攒够一行解析一行，按 id 找对应的 promise 兑现或拒绝。
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
        buffer += chunk
        let cut: number
        while ((cut = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, cut)
            buffer = buffer.slice(cut + 1)
            if (!line.trim()) continue
            // 契约是 stdout 只放 JSON 行；不是就崩，但报错要指到那行原文上。
            let response: { id: number; value?: unknown; error?: string }
            try {
                response = JSON.parse(line)
            } catch {
                throw new Error(`子进程 stdout 上不是 JSON 行：${line}`)
            }
            const { id: callId, value, error } = response
            const wait = pending.get(callId)
            if (!wait) continue // 已经不在了（比如子进程退出过），丢掉
            pending.delete(callId)
            if (error === undefined) wait.resolve(value)
            else wait.reject(new Error(error))
        }
    })
    // 子进程退出或出错：把还挂着的调用全部拒绝，别让调用方永远等着；也从集合里移除，别让集合一直涨。
    const fail = (reason: Error) => {
        children.delete(child)
        for (const wait of pending.values()) wait.reject(reason)
        pending.clear()
    }
    child.on('close', () => fail(new Error('子进程退出了')))
    child.on('error', error => fail(error))
    // 调用：编号自增，写一行 JSON 进 stdin，等子进程回同编号的那行。
    const call = (name: string, args: unknown) =>
        new Promise((resolve, reject) => {
            pending.set(++id, { resolve, reject })
            child.stdin.write(`${JSON.stringify({ id, name, args })}\n`)
        })
    return { call, kill: () => child.kill() }
}
