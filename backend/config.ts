/*
配置文件：全项目只有这里知道 config.json 在哪、怎么读写。后端和启动器都从这里读。
没有 config.json 时，第一次读就从 config.example.json 复制一份（默认值都写在那份文件里，代码里不藏默认值）。

config.json 的形状：
    core      原样交给 agent-core（Agent.create 的参数）
    server    { port }，后端端口
    disabled  关掉的模组名
    其余每块   名字是模组文件夹名，里面写什么由模组定
*/

import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Config = Record<string, any>

const root = join(import.meta.dir, '..')
export const path = process.env.AGENT_CONFIG ?? join(root, 'config.json')

export function read(): Config {
    if (!existsSync(path)) copyFileSync(join(root, 'config.example.json'), path)
    return JSON.parse(readFileSync(path, 'utf8'))
}

export function write(config: Config) {
    writeFileSync(path, JSON.stringify(config, null, 2))
}
