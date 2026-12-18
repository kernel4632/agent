/*
「正在写出的回复」的规则：收到一条推送后，草稿变成什么。后端（记进 snapshot）和网页（显示）共用这一份。
- 正文片段（不含压缩请求的）接在后面；
- 一条消息写进历史、请求失败、回复结束时清空（写完的回复已经在历史里了，失败的那次片段作废）。
*/

export function draft(current: string, event: any): string {
    if (event.type === 'text' && !event.compact) return current + event.text
    if (event.type === 'message' || event.type === 'request-error' || (event.type === 'running' && !event.running)) return ''
    return current
}
