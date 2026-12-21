<!-- 分组会话导航，侧栏和首页共用。示例 <SessionList />。 -->
<script setup lang="ts">
import { computed } from 'vue'
import { KimaIcon } from '@kernel4632/kima'
import { chat } from 'frontend'
import { groupByDay, isVisible, store, useSession } from './store'
import SessionMenu from './SessionMenu.vue'

const sections = computed(() => {
    const items = store.sessions.filter(isVisible) // 隐藏规则沿用会话状态模块。
    const pinned = items.filter(item => item.pinned)
    return [
        ...(pinned.length ? [{ label: '置顶', items: pinned }] : []),
        ...groupByDay(items.filter(item => !item.pinned)),
    ]
})
</script>

<template>
    <nav class="session-list" aria-label="会话列表">
        <section v-for="section in sections" :key="section.label" :aria-label="section.label">
            <h2 class="group">{{ section.label }}</h2>
            <ul>
                <li
                    v-for="item in section.items"
                    :key="item.id"
                    class="item"
                    :class="{ 'item--current': item.id === chat.current }"
                >
                    <button
                        type="button"
                        class="item__open"
                        :aria-current="item.id === chat.current ? 'page' : undefined"
                        :title="item.title || '新对话'"
                        @click="useSession(item.id)"
                    >
                        <span class="item__title">{{ item.title || '新对话' }}</span>
                        <span
                            v-if="item.id === chat.current && chat.run !== null"
                            class="item__dot"
                            role="status"
                            aria-label="正在生成"
                        ></span>
                    </button>
                    <KimaIcon v-if="item.pinned" class="item__pin" icon="mdi:pin-outline" :size="16" />
                    <SessionMenu :item="item" />
                </li>
            </ul>
        </section>
        <p v-if="!sections.length" class="empty">暂无会话</p>
    </nav>
</template>

<style scoped>
.session-list {
    min-width: 0;
    width: 100%;
}
.group {
    margin: 0;
    padding: 16px 12px 6px;
    font-size: 11px;
    line-height: 20px;
    font-weight: 500;
    color: var(--kima-on-surface-variant);
}
ul {
    margin: 0;
    padding: 0;
    list-style: none;
}
.item {
    display: flex;
    position: relative;
    align-items: center;
    min-height: 44px;
    border-radius: 8px;
}
.item:hover {
    background: var(--kima-surface-container);
}
.item--current,
.item--current:hover {
    background: var(--kima-secondary-container);
}
.item__pin {
    position: absolute;
    left: 12px;
    color: var(--kima-on-surface-variant);
    pointer-events: none;
}
.item:has(.item__pin) .item__open {
    padding-left: 36px;
}
.item__open {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 44px;
    padding: 0 8px 0 12px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    font-size: 13px;
    text-align: left;
    color: var(--kima-on-surface);
    background: transparent;
    cursor: pointer;
}
.item--current .item__open {
    color: var(--kima-on-secondary-container);
    font-weight: 600;
}
.item__open:focus-visible {
    outline: 2px solid var(--kima-primary);
    outline-offset: -2px;
}
.item__title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
.item__dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--kima-primary);
}
.empty {
    padding: 12px;
    font-size: 13px;
    color: var(--kima-on-surface-variant);
}
</style>
