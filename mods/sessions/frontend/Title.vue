<!--
顶栏中间的标题区（基座渲染在 topbar 中间）：两行——
对话标题（单行省略，点击弹对话框内联改名）+ 下方小字当前模型（config.settings.model）。
-->
<script setup lang="ts">
import { ref } from 'vue'
import { KimaButton, KimaInput } from '@kernel4632/kima'
import { config } from 'frontend'
import { current, patchSession } from './store'

const renaming = ref(false)
const renameValue = ref('')

function open() {
    if (!current.value) return
    renameValue.value = current.value.title
    renaming.value = true
}

async function save() {
    if (current.value && renameValue.value.trim())
        await patchSession(current.value.id, { title: renameValue.value.trim() })
    renaming.value = false
}
</script>

<template>
    <div class="title">
        <button class="title__name" title="点击改名" @click="open">{{ current?.title || '新对话' }}</button>
        <span class="title__model">{{ config.settings?.model || '还没有选择模型' }}</span>
        <m3e-dialog :open="renaming" dismissible @closed="renaming = false">
            <span slot="header">改名</span>
            <KimaInput
                :model-value="renameValue"
                placeholder="会话标题"
                @update:model-value="renameValue = String($event ?? '')"
                @enter="save"
            />
            <div slot="actions" end>
                <KimaButton variant="text" @click="renaming = false">取消</KimaButton>
                <KimaButton variant="filled" @click="save">确定</KimaButton>
            </div>
        </m3e-dialog>
    </div>
</template>

<style scoped>
.title {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
}

.title__name {
    max-width: 40vw;
    padding: 0;
    border: 0;
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    color: var(--kima-on-surface);
    background: transparent;
    cursor: pointer;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.title__model {
    font-size: 11px; /* M3 label small；Rikka 的 8sp 是安卓 sp，网页上 8px 看不清 */
    color: var(--kima-on-surface-variant);
}
</style>
