<!-- 顶栏新对话与删除动作。基座通过 ui.topbar 渲染 <Actions />。 -->
<script setup lang="ts">
import { ref, useId } from 'vue'
import { KimaButton } from '@kernel4632/kima'
import '@m3e/web/menu'
import type { M3eMenuElement } from '@m3e/web/menu'
import { chat } from 'frontend'
import { createSession, removeSession } from './store'

const menuId = useId() // 顶栏菜单与会话菜单各有独立标识。
const menu = ref<M3eMenuElement>()
const expanded = ref(false)
</script>

<template>
    <KimaButton
        variant="text"
        icon="mdi:plus"
        :height="44"
        title="新对话"
        aria-label="新对话"
        @click="createSession()"
    />
    <KimaButton
        variant="text"
        icon="mdi:dots-horizontal"
        :height="44"
        title="更多操作"
        aria-label="更多会话操作"
        aria-haspopup="menu"
        :aria-controls="menuId"
        :aria-expanded="expanded"
        :disabled="!chat.current"
        @click="menu?.toggle($event.currentTarget as HTMLElement)"
    />
    <m3e-menu :id="menuId" ref="menu" @toggle="expanded = menu?.isOpen ?? false">
        <m3e-menu-item class="danger" :disabled="!chat.current" @click="removeSession(chat.current)"
            >删除当前会话</m3e-menu-item
        >
    </m3e-menu>
</template>

<style scoped>
.danger {
    --m3e-menu-item-color: var(--kima-error);
}
</style>
