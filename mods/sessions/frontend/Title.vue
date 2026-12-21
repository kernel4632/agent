<!--
顶栏中间的标题区（基座渲染在 topbar 中间）：两行——
对话标题（单行省略，点击弹对话框内联改名）+ 下方小字当前模型（config.settings.model）。
-->
<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { KimaButton, KimaInput } from '@kernel4632/kima'
import { config } from 'frontend'
import { current, patchSession } from './store'

const renaming = ref(false)
const renameValue = ref('')
const input = ref<InstanceType<typeof KimaInput>>()

async function open() {
    if (!current.value) return
    renameValue.value = current.value.title
    renaming.value = true
    await nextTick()
    input.value?.focus()
}

async function save() {
    if (!renameValue.value.trim()) return
    if (current.value && renameValue.value.trim())
        await patchSession(current.value.id, { title: renameValue.value.trim() })
    renaming.value = false
}
</script>

<template>
    <div class="title">
        <button
            type="button"
            class="title__name"
            :disabled="!current"
            :title="current?.title || '新对话'"
            aria-label="修改会话标题"
            @click="open"
        >
            <span class="title__text">{{ current?.title || '新对话' }}</span>
            <span class="title__model" :title="config.settings?.model">{{
                config.settings?.model || '还没有选择模型'
            }}</span>
        </button>
        <m3e-dialog :open="renaming" dismissible @closed="renaming = false">
            <span slot="header">改名</span>
            <KimaInput
                ref="input"
                :model-value="renameValue"
                aria-label="会话标题"
                placeholder="会话标题"
                @update:model-value="renameValue = String($event ?? '')"
                @enter="save"
            />
            <div slot="actions" end>
                <KimaButton variant="text" @click="renaming = false">取消</KimaButton>
                <KimaButton variant="filled" :disabled="!renameValue.trim()" @click="save">保存</KimaButton>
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
    overflow: hidden;
    width: 100%;
}

.title__name {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    max-width: 100%;
    height: 44px;
    min-width: 0;
    padding: 0;
    border: 0;
    font: inherit;
    font-size: 16px;
    line-height: 24px;
    font-weight: 600;
    color: var(--kima-on-surface);
    background: transparent;
    cursor: pointer;
}

.title__text,
.title__model {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.title__model {
    font-size: 12px;
    font-weight: 400;
    line-height: 18px;
    color: var(--kima-on-surface-variant);
}
.title__name:disabled {
    cursor: default;
}
.title__name:focus-visible {
    outline: 2px solid var(--kima-primary);
    outline-offset: -2px;
    border-radius: 4px;
}
</style>
