<!--
没打开会话时的主区域（基座在 history 和 draft 都空时渲染）：
顶部「新草稿」按钮（新建会话并切换），下面按天分组的会话列表（和侧栏同一份）。
-->
<script setup lang="ts">
import { KimaButton } from '@kernel4632/kima'
import { createSession } from './store'
import SessionList from './SessionList.vue'
</script>

<template>
    <div class="home-mod">
        <KimaButton id="sessions-new" variant="filled" icon="mdi:plus" :height="44" @click="createSession()"
            >新对话</KimaButton
        >
        <SessionList />
    </div>
</template>

<style scoped>
.home-mod {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(560px, 100%);
    min-width: 0;
    margin-inline: auto;
}
</style>
