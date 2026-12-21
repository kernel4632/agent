/*
bridge 测试用的子进程：从 stdin 每行读一个 { id, name, args }，算完往 stdout 写一行：
    name 是 double   回 { id, value: args.n * 2 }
    其他             回 { id, error: '故意失败' }
一直循环不退出，由测试调 kill() 结束（tests/start.test.ts）。
*/

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', chunk => {
    buffer += chunk
    let cut: number
    while ((cut = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, cut)
        buffer = buffer.slice(cut + 1)
        if (!line.trim()) continue
        const { id, name, args } = JSON.parse(line)
        const out = name === 'double' ? { id, value: args.n * 2 } : { id, error: '故意失败' }
        process.stdout.write(JSON.stringify(out) + '\n')
    }
})
