<!--
设置按钮和设置面板。左边是分组（基础、服务、每个带 config.ts 的开着的模组），右边是这一组的表单。
改的是一份草稿，点「保存」才整份写回 config.json；core 和「当前模型」立即生效，其余看模组怎么读。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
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

function show() {
    draft.value = JSON.parse(JSON.stringify(config))
    message.value = ''
    open.value = true
}

async function save() {
    const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft.value),
    })
    message.value = response.ok ? '已保存' : `保存失败（${response.status}）`
}
</script>

<template>
    <button class="trigger" type="button" title="设置" @click="show">设置</button>
    <div v-if="open" class="mask" @click.self="open = false">
        <div class="panel" role="dialog" aria-label="设置">
            <nav class="nav">
                <button
                    v-for="item in sections"
                    :key="item.key"
                    type="button"
                    :class="{ active: current === item.key }"
                    @click="current = item.key"
                >
                    {{ item.section.label }}
                </button>
            </nav>
            <div class="body">
                <template v-for="item in sections" :key="item.key">
                    <Fields
                        v-if="current === item.key"
                        :fields="item.section.fields"
                        :values="ensure(draft, item.key, {})"
                        :root="draft"
                    />
                </template>
            </div>
            <footer class="footer">
                <span class="message">{{ message }}</span>
                <button type="button" @click="open = false">关闭</button>
                <button type="button" class="primary" @click="save">保存</button>
            </footer>
        </div>
    </div>
</template>

<style scoped>
.trigger,
.footer button {
    padding: 4px 12px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 999px;
    font: inherit;
    color: var(--kima-on-surface);
    background: var(--kima-surface-container);
    cursor: pointer;
}

.mask {
    position: fixed;
    inset: 0;
    z-index: 10;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 0.25);
}

.panel {
    display: grid;
    grid-template-columns: 180px 1fr;
    grid-template-rows: 1fr auto;
    width: min(860px, 94vw);
    height: min(640px, 90vh);
    border-radius: 28px;
    background: var(--kima-surface-container-low);
    overflow: hidden;
}

.nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 8px;
    border-right: 1px solid var(--kima-outline-variant);
}

.nav button {
    padding: 8px 10px;
    border: 0;
    border-radius: 8px;
    font: inherit;
    text-align: left;
    color: var(--kima-on-surface);
    background: transparent;
    cursor: pointer;
}

.nav button.active {
    color: var(--kima-on-secondary-container);
    background: var(--kima-secondary-container);
}

.body {
    padding: 16px 20px;
    overflow-y: auto;
}

.footer {
    display: flex;
    grid-column: 1 / -1;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid var(--kima-outline-variant);
}

.message {
    flex: 1;
    color: var(--kima-on-surface-variant);
}

.footer .primary {
    border-color: transparent;
    color: var(--kima-on-primary);
    background: var(--kima-primary);
}
</style>
