<!--
顶部标签条（基座在标签模式下渲染在顶栏上方）：每个会话一个标签。
当前会话生成中 = 绿点；悬停出预览卡（最近几条消息，fixed 定位避开标签条的滚动裁剪）；
标签上有关闭按钮；右键出菜单（同侧栏菜单 + 关闭）。拖动排序，顺序存 localStorage。
-->
<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { KimaButton, KimaInput, KimaPopover } from '@kernel4632/kima'
import { chat, messageText, type Message } from 'frontend'
import { closeTab, patchSession, removeSession, store, useSession, type SessionMeta } from './store'

const ORDER_KEY = 'agent:sessions:order'
const HOUR = 3600 * 1000

// 标签顺序：localStorage 里记着的排前面，新会话按更新时间接在后面；关掉的标签不显示。
const order = ref<string[]>(JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]'))
const ordered = computed(() => {
    const known = store.sessions
    const ids = order.value.filter(id => known.some(item => item.id === id))
    for (const item of known) if (!ids.includes(item.id)) ids.push(item.id)
    return ids.map(id => known.find(item => item.id === id)!).filter(item => !store.closedIds.includes(item.id))
})

// 菜单、悬停预览（拉一次完整会话，取最近三条）、拖动。
const menus = reactive<Record<string, boolean>>({})
const previews = reactive<Record<string, Message[]>>({})
const previewAt = reactive<Record<string, { top: number; left: number }>>({})
const previewing = ref('')
let dragging = ''

function onDragStart(id: string) {
    dragging = id
}

function onDrop(target: string) {
    if (!dragging || dragging === target) return
    const ids = ordered.value.map(item => item.id)
    ids.splice(ids.indexOf(dragging), 1)
    ids.splice(ids.indexOf(target), 0, dragging)
    order.value = ids
    localStorage.setItem(ORDER_KEY, JSON.stringify(ids))
    dragging = ''
}

// 悬停时拉一次完整会话（含 history）做预览卡；位置记下来，卡片用 fixed 定位。
async function showPreview(event: MouseEvent, id: string) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    previewAt[id] = { top: rect.bottom + 4, left: Math.max(8, rect.left) }
    previewing.value = id
    if (!previews[id]) {
        const session = await fetch(`/api/sessions/${id}`).then(response => response.json())
        previews[id] = session.history.slice(-3)
    }
}

// 菜单动作（和侧栏同一套，多一个关闭）。
const renaming = ref<SessionMeta | null>(null)
const renameValue = ref('')

function closeMenus(item: SessionMeta) {
    menus[item.id] = false
}

function openRename(item: SessionMeta) {
    renaming.value = item
    renameValue.value = item.title
    closeMenus(item)
}

async function saveRename() {
    if (renaming.value && renameValue.value.trim())
        await patchSession(renaming.value.id, { title: renameValue.value.trim() })
    renaming.value = null
}

async function togglePin(item: SessionMeta) {
    await patchSession(item.id, { pinned: !item.pinned })
    closeMenus(item)
}

async function hide(item: SessionMeta, hidden: number | 'reply' | null) {
    await patchSession(item.id, { hidden })
    closeMenus(item)
}

async function remove(item: SessionMeta) {
    await removeSession(item.id)
    closeMenus(item)
}

function close(item: SessionMeta) {
    closeTab(item.id)
    closeMenus(item)
}
</script>

<template>
    <div class="tabs-mod">
        <KimaPopover v-for="item in ordered" :key="item.id" v-model:open="menus[item.id]" hide-trigger>
            <template #trigger>
                <div
                    class="tab"
                    :class="{ 'tab--active': item.id === store.current }"
                    draggable="true"
                    @click.stop="useSession(item.id)"
                    @contextmenu.prevent="menus[item.id] = true"
                    @dragstart="onDragStart(item.id)"
                    @dragover.prevent
                    @drop="onDrop(item.id)"
                    @mouseenter="showPreview($event, item.id)"
                    @mouseleave="previewing = ''"
                >
                    <span class="tab__title">{{ item.title || '新对话' }}</span>
                    <span v-if="item.id === store.current && chat.run !== null" class="tab__dot"></span>
                    <button class="tab__close" title="关闭" @click.stop="closeTab(item.id)">×</button>
                    <div
                        v-if="previewing === item.id && previews[item.id]"
                        class="preview"
                        :style="{ top: `${previewAt[item.id].top}px`, left: `${previewAt[item.id].left}px` }"
                    >
                        <div v-for="(message, index) in previews[item.id]" :key="index" class="preview__line">
                            {{ message.role === 'user' ? '我：' : '' }}{{ messageText(message) }}
                        </div>
                    </div>
                </div>
            </template>
            <template #default>
                <button class="menu-item" @click="openRename(item)">改名</button>
                <button class="menu-item" @click="togglePin(item)">{{ item.pinned ? '取消置顶' : '置顶' }}</button>
                <KimaPopover hide-trigger>
                    <template #trigger>
                        <button class="menu-item">隐藏</button>
                    </template>
                    <template #default>
                        <button class="menu-item" @click="hide(item, Date.now() + HOUR)">1 小时</button>
                        <button class="menu-item" @click="hide(item, Date.now() + 4 * HOUR)">4 小时</button>
                        <button class="menu-item" @click="hide(item, Date.now() + 24 * HOUR)">1 天</button>
                        <button class="menu-item" @click="hide(item, 'reply')">直到回复</button>
                        <button class="menu-item" @click="hide(item, Date.now() + 365 * 24 * HOUR)">永久</button>
                    </template>
                </KimaPopover>
                <button class="menu-item menu-item--danger" @click="remove(item)">删除</button>
                <button class="menu-item" @click="close(item)">关闭</button>
            </template>
        </KimaPopover>
        <m3e-dialog :open="!!renaming" dismissible @closed="renaming = null">
            <span slot="header">改名</span>
            <KimaInput
                :model-value="renameValue"
                placeholder="会话标题"
                @update:model-value="renameValue = String($event ?? '')"
                @enter="saveRename"
            />
            <div slot="actions" end>
                <KimaButton variant="text" @click="renaming = null">取消</KimaButton>
                <KimaButton variant="filled" @click="saveRename">确定</KimaButton>
            </div>
        </m3e-dialog>
    </div>
</template>

<style scoped>
.tabs-mod {
    display: flex;
    gap: 4px;
    min-width: 0;
}

.tab {
    position: relative;
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    max-width: 220px;
    padding: 6px 8px 6px 12px;
    border-radius: 12px 12px 0 0;
    font-size: 13px;
    color: var(--kima-on-surface-variant);
    background: var(--kima-surface-container-low);
    cursor: pointer;
}

.tab--active {
    color: var(--kima-on-surface);
    background: var(--kima-secondary-container);
}

.tab__title {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

/* 当前会话生成中的绿点。 */
.tab__dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4caf50;
}

.tab__close {
    flex: none;
    padding: 0 4px;
    border: 0;
    border-radius: 50%;
    font: inherit;
    color: var(--kima-on-surface-variant);
    background: transparent;
    cursor: pointer;
}

/* 悬停预览卡：fixed 定位，避开标签条 overflow 的裁剪。 */
.preview {
    position: fixed;
    z-index: 1000;
    min-width: 240px;
    max-width: 320px;
    padding: 8px 10px;
    border-radius: 12px;
    background: var(--kima-surface-container-low);
    box-shadow:
        0 6px 20px rgb(0 0 0 / 0.16),
        0 0 0 1px rgb(0 0 0 / 0.04);
}

.preview__line {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 12px;
    line-height: 1.8;
    color: var(--kima-on-surface-variant);
}

.menu-item {
    display: block;
    width: 100%;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 13px;
    text-align: left;
    color: var(--kima-on-surface);
    background: transparent;
    cursor: pointer;
}

.menu-item:hover {
    background: var(--kima-surface-container);
}

.menu-item--danger {
    color: var(--kima-error);
}
</style>
