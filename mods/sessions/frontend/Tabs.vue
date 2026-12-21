<!-- 会话标签导航，支持方向键、Home/End、Delete 和拖动排序。由基座标签模式渲染 <Tabs />。 -->
<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { chat, messageText, type Message } from 'frontend'
import { closeTab, store, useSession } from './store'
import SessionMenu from './SessionMenu.vue'

const ORDER_KEY = 'agent:sessions:order'
const order = ref<string[]>(JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]'))
const ordered = computed(() => {
    const known = store.sessions // 列表是会话来源，排序仅保存标识。
    const ids = order.value.filter(id => known.some(item => item.id === id))
    for (const item of known) if (!ids.includes(item.id)) ids.push(item.id)
    return ids.map(id => known.find(item => item.id === id)!).filter(item => !store.closedIds.includes(item.id))
})
const root = ref<HTMLElement>()
const previews = reactive<Record<string, Message[]>>({})
const previewing = ref('')
const previewAt = ref({ top: 0, left: 0 })
let dragging = ''

function onDrop(target: string) {
    if (!dragging || dragging === target) return
    const ids = ordered.value.map(item => item.id) // 拖动只调整标签，不改变会话数据。
    ids.splice(ids.indexOf(dragging), 1)
    ids.splice(ids.indexOf(target), 0, dragging)
    order.value = ids
    localStorage.setItem(ORDER_KEY, JSON.stringify(ids))
    dragging = ''
}

async function showPreview(event: MouseEvent, id: string) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    previewAt.value = { top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)) }
    previewing.value = id
    if (!previews[id]) {
        const session = await fetch(`/api/sessions/${id}`).then(response => response.json())
        previews[id] = session.history.slice(-3) // 仅展示最近三条，保持预览紧凑。
    }
}

function openContextMenu(event: MouseEvent) {
    previewing.value = '' // 菜单打开时收起预览，避免遮住操作。
    const target = event.currentTarget as HTMLElement
    target.querySelector<HTMLButtonElement>('[data-session-menu]')?.click()
}

async function close(index: number) {
    closeTab(ordered.value[index]!.id) // 当前会话关闭后由状态模块返回首页。
    previewing.value = ''
    await nextTick()
    const remaining = root.value!.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    if (remaining.length) remaining[Math.min(index, remaining.length - 1)]!.focus()
    else document.querySelector<HTMLElement>('#sessions-new')?.focus()
}

function startDragging(event: DragEvent, id: string) {
    dragging = id // 记录当前拖动的标签
    previewing.value = '' // 拖动开始后关闭悬停预览
    event.dataTransfer?.setData('text/plain', id) // Firefox 需要拖动数据才会启动拖放。
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

async function onKeydown(event: KeyboardEvent, index: number) {
    const buttons = Array.from(root.value!.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    const targets: Record<string, number> = {
        ArrowRight: (index + 1) % buttons.length,
        ArrowLeft: (index - 1 + buttons.length) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
    }
    if (event.key === 'Delete') {
        event.preventDefault()
        await close(index)
        return
    }
    if (!(event.key in targets)) return
    event.preventDefault()
    buttons[targets[event.key]!]!.focus() // 手动激活模式，Enter/Space 才切换会话。
}
</script>

<template>
    <div ref="root" class="tabs-mod" role="tablist" aria-label="打开的会话">
        <div
            v-for="(item, index) in ordered"
            :key="item.id"
            class="tab"
            role="presentation"
            :class="{ 'tab--active': item.id === chat.current }"
            draggable="true"
            @dragstart="startDragging($event, item.id)"
            @dragend="dragging = ''"
            @dragover.prevent
            @drop="onDrop(item.id)"
            @mouseenter="showPreview($event, item.id)"
            @mouseleave="previewing = ''"
            @contextmenu.prevent="openContextMenu"
        >
            <button
                type="button"
                class="tab__open"
                role="tab"
                :aria-selected="item.id === chat.current"
                :tabindex="
                    item.id === chat.current || (!ordered.some(tab => tab.id === chat.current) && index === 0) ? 0 : -1
                "
                :title="item.title || '新对话'"
                @click="useSession(item.id)"
                @keydown="onKeydown($event, index)"
                @focus="previewing = ''"
            >
                <span class="tab__title">{{ item.title || '新对话' }}</span>
                <span
                    v-if="item.id === chat.current && chat.run !== null"
                    class="tab__dot"
                    role="status"
                    aria-label="正在生成"
                ></span>
            </button>
            <SessionMenu :item="item" closable @close="close(index)" />
            <button
                type="button"
                class="tab__close"
                :aria-label="`关闭${item.title || '新对话'}标签`"
                @click="close(index)"
            >
                ×
            </button>
        </div>
        <Teleport to="body">
            <div
                v-if="previewing && previews[previewing]"
                class="preview"
                :style="{ top: `${previewAt.top}px`, left: `${previewAt.left}px` }"
                aria-hidden="true"
            >
                <div v-for="(message, index) in previews[previewing]" :key="index" class="preview__line">
                    {{ message.role === 'user' ? '我：' : '' }}{{ messageText(message) }}
                </div>
            </div>
        </Teleport>
    </div>
</template>

<style scoped>
.tabs-mod {
    display: flex;
    gap: 4px;
    min-width: 0;
    overflow-x: auto;
}
.tab {
    display: flex;
    flex: none;
    align-items: center;
    max-width: 264px;
    min-height: 44px;
    border-radius: 8px 8px 0 0;
    color: var(--kima-on-surface-variant);
    background: var(--kima-surface-container-low);
}
.tab--active {
    color: var(--kima-on-secondary-container);
    background: var(--kima-secondary-container);
}
.tab__open {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
    padding: 0 4px 0 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 13px;
    color: inherit;
    background: transparent;
    cursor: pointer;
}
.tab--active .tab__open {
    font-weight: 600;
}
.tab__title {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.tab__dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--kima-primary);
}
.tab__close {
    flex: none;
    width: 32px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 20px;
    color: inherit;
    background: transparent;
    cursor: pointer;
}
.tab__close:hover {
    background: var(--kima-surface-container-high);
}
.tab__open:focus-visible,
.tab__close:focus-visible {
    outline: 2px solid var(--kima-primary);
    outline-offset: -2px;
}
.preview {
    position: fixed;
    z-index: 1000;
    box-sizing: border-box;
    width: min(320px, calc(100vw - 16px));
    padding: 12px;
    border-radius: 12px;
    background: var(--kima-surface-container-high);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.16);
    pointer-events: none;
}
.preview__line {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 12px;
    line-height: 1.8;
    color: var(--kima-on-surface-variant);
}
@media (pointer: coarse) {
    .tab__close {
        width: 44px;
        height: 44px;
    }
}
</style>
