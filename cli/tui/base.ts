/*
TUI 要连的后端地址：启动器（load/run.ts 的 tui 模式）智能判断后通过 AGENT_BASE 传进来
（可能是已经跑着的服务，也可能是它刚在进程里带起来的）。直接跑本文件时从 config.json 推。
*/
import { read } from 'backend/config'

export const base = process.env.AGENT_BASE ?? `http://127.0.0.1:${read().server.port}`
