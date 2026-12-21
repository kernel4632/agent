<!--
设置按钮和设置面板。左边是分组（基础、服务、每个带 config.ts 的开着的模组），右边是这一组的表单。
改的是一份草稿，点「保存」才整份写回 config.json；core 和「当前模型」立即生效，其余看模组怎么读。
-->
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { KimaButton } from '@kernel4632/kima'
import '@m3e/web/dialog'
import type { M3eDialogElement } from '@m3e/web/dialog'
import { config, settings } from 'frontend'
import { core, server } from '../core'
import { ensure, type Section, type Values } from '../schema'
import Fields from './Fields.vue'

// 分组：基座的 core 和 server 在前，后面接各模组填进来的 settings（每项是 { name, section }，加载器按加载顺序 push，被关掉的模组不在里面）。
const sections = computed(() => [
    { key: 'core', section: core as Section },
    { key: 'server', section: server as Section },
    ...settings.map(item => ({ key: item.name, section: item.section })),
])

const open = ref(false)
const current = ref('core')
const draft = ref<Values>({})
const message = ref('')
const saving = ref(false) // 保存期间禁用重复提交，状态通过底栏读屏播报。
const failed = ref(false)
const dialog = ref<M3eDialogElement>()
let trigger: HTMLElement | null = null // 关闭后把键盘焦点交回打开设置的按钮。
const selected = computed(() => sections.value.find(item => item.key === current.value)!)

async function show(event: MouseEvent) {
    trigger = event.currentTarget as HTMLElement
    draft.value = JSON.parse(JSON.stringify(config))
    message.value = ''
    failed.value = false
    open.value = true
    await nextTick() // 先渲染草稿，再让对话框选择初始焦点。
    await dialog.value!.show()
}

function closed() {
    open.value = false
    trigger?.focus()
}

async function save() {
    saving.value = true
    message.value = ''
    failed.value = false
    try {
        const response = await fetch('/api/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(draft.value),
        })
        failed.value = !response.ok
        const result = await response.text()
        message.value = response.ok ? '已保存' : `保存失败（${response.status}）· ${result || '服务器没有返回原因'}`
    } catch (reason) {
        failed.value = true
        message.value = `保存失败 · ${(reason as Error).message}` // 网络错误保留草稿，用户可以重试。
    } finally {
        saving.value = false
    }
}
</script>

<template>
    <KimaButton variant="text" title="设置" aria-haspopup="dialog" :disabled="!config.server" @click="show"
        >设置</KimaButton
    >
    <m3e-dialog ref="dialog" class="settings-dialog" dismissible close-label="关闭设置" @closed="closed">
        <div slot="header" class="heading">
            <h2>设置</h2>
            <p>调整 Agent 与模组，保存后应用更改</p>
        </div>
        <div v-if="open" class="panel">
            <nav class="nav" aria-label="设置分组">
                <KimaButton
                    v-for="item in sections"
                    :key="item.key"
                    :variant="current === item.key ? 'tonal' : 'text'"
                    :aria-current="current === item.key ? 'page' : undefined"
                    @click="current = item.key"
                >
                    {{ item.section.label }}
                </KimaButton>
            </nav>
            <section :key="current" class="body" aria-labelledby="settings-section-heading">
                <h3 id="settings-section-heading">{{ selected.section.label }}</h3>
                <Fields :fields="selected.section.fields" :values="ensure(draft, selected.key, {})" :root="draft" />
            </section>
        </div>
        <footer slot="actions" class="footer">
            <span class="message" :class="{ 'message--error': failed }" role="status" aria-live="polite">
                {{ saving ? '正在保存…' : message }}
            </span>
            <KimaButton variant="text" @click="dialog!.hide()">关闭</KimaButton>
            <KimaButton variant="filled" :loading="saving" :disabled="saving" @click="save">保存</KimaButton>
        </footer>
    </m3e-dialog>
</template>

<style scoped>
.settings-dialog {
    --m3e-dialog-min-width: 0px;
    --m3e-dialog-max-width: min(1000px, calc(100vw - 32px));
    --m3e-dialog-max-height: calc(100dvh - 32px);
    --m3e-dialog-container-color: var(--kima-surface-container-low);
    --m3e-dialog-content-color: var(--kima-on-surface);
}

.heading h2 {
    margin: 0;
    font-size: 26px;
    font-weight: 600;
    letter-spacing: -0.5px;
}

.heading p {
    margin: 6px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--kima-on-surface-variant);
}

.panel {
    display: grid;
    grid-template-columns: 190px minmax(0, 1fr);
    gap: 20px;
    width: min(900px, calc(100vw - 80px));
    max-width: 100%;
    min-height: 0;
    align-self: stretch;
    align-items: start;
    max-height: calc(100dvh - 240px);
    overflow-y: auto;
    overscroll-behavior: contain;
}

.nav {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 4px;
    border-radius: 24px;
    background: var(--kima-surface-container);
}

.nav :deep(.kima-button) {
    justify-content: flex-start;
    height: auto;
    min-height: 44px;
    white-space: normal;
    text-align: left;
}

.body {
    min-width: 0;
    padding: 4px 0 16px;
    overflow-wrap: anywhere;
}

.body :deep(.fields) {
    min-width: 0;
}

.body h3 {
    margin: 0 0 24px;
    font-size: 20px;
    font-weight: 600;
}

.footer {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
}

.message {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    overflow-wrap: anywhere;
    color: var(--kima-on-surface-variant);
}

.message--error {
    color: var(--kima-error);
}

@media (max-width: 640px) {
    .settings-dialog {
        --m3e-dialog-max-width: calc(100vw - 16px);
        --m3e-dialog-max-height: calc(100dvh - 16px);
    }

    .panel {
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        width: calc(100vw - 64px);
    }

    .body {
        padding-bottom: 24px;
    }

    .nav {
        flex-direction: row;
        flex-wrap: wrap;
        border-radius: 20px;
    }

    .nav :deep(.kima-button) {
        flex: 1 1 auto;
        justify-content: center;
    }

    .footer {
        flex-wrap: wrap;
        justify-content: flex-end;
    }

    .message {
        flex-basis: 100%;
    }
}
</style>
