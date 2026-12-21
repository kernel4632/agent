<!--
会话列表：置顶区在最上（图钉图标），下面按日期分组（今天 / 昨天 / 七天内 / 更早）。
当前会话 secondaryContainer 底色高亮，正在生成的带绿点。悬停出菜单：
改名（对话框）、置顶 / 取消置顶、隐藏（1小时 / 4小时 / 1天 / 直到回复 / 永久）、删除（错误色）。
侧栏和 home 共用它。
-->
<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { KimaButton, KimaIcon, KimaInput, KimaPopover } from '@kernel4632/kima'
import { chat } from 'frontend'
import { groupByDay, isVisible, patchSession, removeSession, store, useSession, type SessionMeta } from './store'

const HOUR = 3600 * 1000

// 置顶区在最上，其余按日期分组；没到期的隐藏不显示。
const sections = computed(() => {
    const items = store.sessions.filter(isVisible)
    const pinned = items.filter(item => item.pinned)
    return [
        ...(pinned.length ? [{ label: '置顶', items: pinned }] : []),
        ...groupByDay(items.filter(item => !item.pinned)),
    ]
})

// 每个会话的菜单开关；改名对话框。
const menus = reactive<Record<string, boolean>>({})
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
</script>

<template>
    <div class="session-list">
        <template v-for="section in sections" :key="section.label">
            <div class="group">{{ section.label }}</div>
            <m3e-list>
                <m3e-list-item
                    v-for="item in section.items"
                    :key="item.id"
                    class="item"
                    :class="{ 'item--current': item.id === store.current }"
                    @click="useSession(item.id)"
                >
                    <span slot="leading" class="item__pin">
                        <KimaIcon v-if="item.pinned" icon="mdi:pin" :size="14" />
                    </span>
                    <span class="item__title">{{ item.title || '新对话' }}</span>
                    <span v-if="item.id === store.current && chat.run !== null" class="item__dot"></span>
                    <span slot="trailing" class="item__more-slot">
                        <KimaPopover v-model:open="menus[item.id]" hide-trigger>
                            <template #trigger>
                                <button class="item__more" title="更多">⋯</button>
                            </template>
                            <template #default>
                                <button class="menu-item" @click.stop="openRename(item)">改名</button>
                                <button class="menu-item" @click.stop="togglePin(item)">
                                    {{ item.pinned ? '取消置顶' : '置顶' }}
                                </button>
                                <KimaPopover hide-trigger>
                                    <template #trigger>
                                        <button class="menu-item">隐藏</button>
                                    </template>
                                    <template #default>
                                        <button class="menu-item" @click="hide(item, Date.now() + HOUR)">1 小时</button>
                                        <button class="menu-item" @click="hide(item, Date.now() + 4 * HOUR)">
                                            4 小时
                                        </button>
                                        <button class="menu-item" @click="hide(item, Date.now() + 24 * HOUR)">
                                            1 天
                                        </button>
                                        <button class="menu-item" @click="hide(item, 'reply')">直到回复</button>
                                        <button class="menu-item" @click="hide(item, Date.now() + 365 * 24 * HOUR)">
                                            永久
                                        </button>
                                    </template>
                                </KimaPopover>
                                <button class="menu-item menu-item--danger" @click.stop="remove(item)">删除</button>
                            </template>
                        </KimaPopover>
                    </span>
                </m3e-list-item>
            </m3e-list>
        </template>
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
.session-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.group {
    padding: 8px 12px 4px;
    font-size: 12px;
    font-weight: 500;
    color: var(--kima-on-surface-variant);
}

.item {
    cursor: pointer;
}

.item--current {
    border-radius: 16px;
    background: var(--kima-secondary-container);
}

.item__title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.item__pin {
    display: inline-flex;
    color: var(--kima-on-surface-variant);
}

/* 正在生成的会话带绿点。 */
.item__dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4caf50;
}

/* 更多按钮悬停才显形。 */
.item__more-slot {
    display: inline-flex;
}

.item__more {
    padding: 2px 8px;
    border: 0;
    border-radius: 999px;
    font: inherit;
    color: var(--kima-on-surface-variant);
    background: transparent;
    cursor: pointer;
    opacity: 0;
}

.item:hover .item__more,
.item__more:focus {
    opacity: 1;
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
