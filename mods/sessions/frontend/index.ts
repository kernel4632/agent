/*
会话模组的前端入口：填槽位、包 chat.receive 收模组事件、注册 Ctrl+Shift+T 重开刚关的标签。

槽位：sidebar = 会话列表，tabs = 顶部标签条，title = 顶栏中间的标题，
topbar = 新对话按钮和更多菜单，home = 没打开会话时的主区域。
*/

import '@m3e/web/dialog' // 注册 m3e-dialog 元素（改名对话框用）
import '@m3e/web/list' // 注册 m3e-list / m3e-list-item 元素（会话列表用）
import { chat, ui } from 'frontend'
import Actions from './Actions.vue'
import Home from './Home.vue'
import Sidebar from './Sidebar.vue'
import Tabs from './Tabs.vue'
import Title from './Title.vue'
import { refresh, store, useSession } from './store'

ui.sidebar.push(Sidebar)
ui.tabs.push(Tabs)
ui.title.push(Title)
ui.topbar.push(Actions)
ui.home.push(Home)

// 切会话：整份换掉 chat；列表事件：重新拉列表。chat.current 是当前会话的单一来源（基座读它）。
const receive = chat.receive
chat.receive = event => {
    if (event.type === 'sessions:switch') {
        chat.current = event.id
        store.closedIds = store.closedIds.filter(id => id !== event.id)
        Object.assign(chat, {
            history: event.history,
            ready: event.ready,
            run: event.run ?? null,
            draft: '',
            error: null,
        })
    } else if (event.type === 'sessions:list') {
        if (typeof event.current === 'string') chat.current = event.current
        void refresh()
    }
    return receive(event)
}

// Ctrl+Shift+T：重开刚关的标签。
window.addEventListener('keydown', event => {
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyT') {
        event.preventDefault()
        if (store.closed) void useSession(store.closed)
    }
})

void refresh()
