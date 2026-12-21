<!--
顶栏右侧动作区（基座渲染在 ui.topbar）：新对话按钮 + 更多菜单（删除当前会话）。
-->
<script setup lang="ts">
import { KimaButton, KimaPopover } from '@kernel4632/kima'
import { createSession, removeSession, store } from './store'
</script>

<template>
    <KimaButton variant="text" icon="mdi:plus" title="新对话" @click="createSession()" />
    <KimaPopover>
        <template #default>
            <button
                class="menu-item menu-item--danger"
                :disabled="!store.current"
                @click="removeSession(store.current)"
            >
                删除当前会话
            </button>
        </template>
    </KimaPopover>
</template>

<style scoped>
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
