/*
会话模组的前端状态：当前会话、会话列表、关掉的标签，以及调后端接口的几个动作。
数据来自 GET /api/sessions；sessions:list 事件到了重新拉，sessions:switch 事件改当前会话。
侧栏、标签条、标题、home 共用这一份。
*/

import { computed, reactive } from 'vue'
import { chat } from 'frontend'

export interface SessionMeta {
    id: string
    title: string
    pinned: boolean
    hidden: number | 'reply' | null
    createdAt: number
    updatedAt: number
}

export const store = reactive({
    sessions: [] as SessionMeta[],
    closed: '', // 最近关闭的标签，Ctrl+Shift+T 重开
    closedIds: [] as string[], // 关掉的标签：文件还在，只是不在标签条里显示
})

// 当前会话 id 的单一来源是 chat.current（基座读它决定显示 home 还是聊天区），这里只做派生。
export const current = computed(() => store.sessions.find(item => item.id === chat.current))

// 重新拉列表。
export async function refresh() {
    const data = await fetch('/api/sessions').then(response => response.json())
    chat.current = data.current
    store.sessions = data.sessions
}

export async function useSession(id: string) {
    await fetch(`/api/sessions/${id}/use`, { method: 'POST' })
}

export async function createSession() {
    await fetch('/api/sessions', { method: 'POST' })
}

export async function patchSession(
    id: string,
    patch: { title?: string; pinned?: boolean; hidden?: number | 'reply' | null },
) {
    await fetch(`/api/sessions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
    })
    await refresh()
}

export async function removeSession(id: string) {
    await fetch(`/api/sessions/${id}`, { method: 'DELETE' })
    await refresh()
}

// 关掉一个标签：文件留着，只是不在标签条里显示；关的是当前会话就回到 home（chat.current 清空）。
export function closeTab(id: string) {
    if (!store.closedIds.includes(id)) store.closedIds.push(id)
    store.closed = id
    if (chat.current === id) {
        chat.current = ''
        Object.assign(chat, { history: [], draft: '', run: null, error: null })
    }
}

// 没到期的隐藏不显示：hidden 是 null、或时间戳已到期，才显示。
export function isVisible(item: SessionMeta) {
    return item.hidden === null || (typeof item.hidden === 'number' && item.hidden <= Date.now())
}

// 按更新日期分组：今天 / 昨天 / 七天内 / 更早。
export function groupByDay(sessions: SessionMeta[]) {
    const start = (time: number) => {
        const date = new Date(time)
        date.setHours(0, 0, 0, 0)
        return date.getTime()
    }
    const today = start(Date.now())
    const day = 24 * 3600 * 1000
    const groups = [
        { label: '今天', items: [] as SessionMeta[] },
        { label: '昨天', items: [] as SessionMeta[] },
        { label: '七天内', items: [] as SessionMeta[] },
        { label: '更早', items: [] as SessionMeta[] },
    ]
    for (const item of sessions) {
        const dayStart = start(item.updatedAt)
        if (dayStart >= today) groups[0].items.push(item)
        else if (dayStart >= today - day) groups[1].items.push(item)
        else if (dayStart >= today - 6 * day) groups[2].items.push(item)
        else groups[3].items.push(item)
    }
    return groups.filter(group => group.items.length > 0)
}
