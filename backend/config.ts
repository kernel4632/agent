/*
配置文件：全项目只有这里知道 config.json 在哪、怎么读写。后端和启动器都从这里读。
默认在用户目录的 .agent/config.json；环境变量 AGENT_CONFIG 可以换成别的路径（像 opencode 的 OPENCODE_CONFIG）。
没有这个文件时，第一次读就从项目里的 config.example.json 复制一份（默认值都写在那份文件里，代码里不藏默认值）。

config.json 的形状：
    core      原样交给 agent-core（Agent.create 的参数）
    server    { port, hostname, devPort }，后端端口、监听地址、开发模式网页端口
    disabled  关掉的模组名
    其余每块   名字是模组文件夹名，里面写什么由模组定
*/

import type { Config as CoreConfig } from '@kernel4632/agent-core'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

// config.json 的形状：已知三块锁住类型，其余块归各模组（名字是模组文件夹名，形状由模组自己定）。
export interface Config {
    core?: Partial<CoreConfig> // 原样交给 agent-core；空的项用 agent-core 自己的默认值，model 没填 = 还没创建 agent
    server: { port: number; hostname?: string; devPort: number } // hostname 没填时 Elysia 用默认（0.0.0.0）
    disabled?: string[] // 关掉的模组名
    [block: string]: any
}

export const path = process.env.AGENT_CONFIG ?? join(homedir(), '.agent', 'config.json')

export function read(): Config {
    if (!existsSync(path)) {
        mkdirSync(dirname(path), { recursive: true })
        copyFileSync(join(import.meta.dir, '..', 'config.example.json'), path)
    }
    return JSON.parse(readFileSync(path, 'utf8'))
}

export function write(config: Config) {
    writeFileSync(path, JSON.stringify(config, null, 2))
}
