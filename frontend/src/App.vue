<!--
聊天界面本体，Material 3 骨架。内容区全是 ui 槽位，模组填组件（槽位表见 app.ts 文件头）。
基座只管壳：侧栏折叠、侧栏 ↔ 顶部标签模式切换（都存 localStorage）、顶栏胶囊滚动浮现、
输入岛居中 ↔ 底部停靠、发送/停止按钮。主题两套：kima 组件读 --kima-*（applyKimaTheme 从种子色生成），
m3e 组件读 --md-sys-color-*（m3e-theme 从种子色生成），都跟随系统亮暗。
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { applyKimaTheme, KimaButton, KimaInput } from '@kernel4632/kima'
import '@m3e/web/theme' // 注册 m3e-theme 元素：给里面的 m3e 组件生成 --md-sys-color-* 变量
import { chat, messageText, ui } from './app'

// 主题种子色：kima（--kima-*）和 m3e（--md-sys-color-*）共用这一个来源。
const SEED = '#6750a4'
applyKimaTheme(SEED) // 写入 --kima-* 颜色变量；系统切换亮暗时 kima 自己重算

const input = ref('')
const list = ref<HTMLElement>()
const floated = ref(false) // 顶栏胶囊背景：消息区滚过顶栏下方才浮现

// 侧栏折叠和导航模式（sidebar = 左侧栏 / tabs = 顶部标签页）：基座记住，存 localStorage。
const collapsed = ref(localStorage.getItem('agent:sidebar') === 'collapsed')
const mode = ref<'sidebar' | 'tabs'>(localStorage.getItem('agent:nav') === 'tabs' ? 'tabs' : 'sidebar')
watch(collapsed, value => localStorage.setItem('agent:sidebar', value ? 'collapsed' : 'expanded'))
watch(mode, value => localStorage.setItem('agent:nav', value))

// 空对话：没有历史也没有草稿（输入岛因此垂直居中）。
const empty = computed(() => !chat.history.length && !chat.draft)
// home：没打开会话（chat.current 为空）且 sessions 模组填了 home 组件时，由它接管主区域。
const showHome = computed(() => chat.current === '' && ui.home.length > 0)

// 显示的消息：跳过 compact 和没有可见文字的（照旧版规则）。
const visible = computed(() => chat.history.filter(message => message.role !== 'compact' && messageText(message)))
// 正在写出的回复也包成一条 assistant 消息交给消息组件（draft 是基座把 text-delta 接起来的文字）。
const draft = computed(() => (chat.draft ? { role: 'assistant', content: [{ type: 'text', text: chat.draft }] } : null))

// 消息和消息下方的附加区：槽位里填的第一个组件；消息组件没填时回落 messageText 纯文本。
const renderMessage = computed(() => ui.message[0] ?? null)
const renderFooter = computed(() => ui.messageFooter[0] ?? null)

function submit() {
    const text = input.value.trim()
    if (!text || chat.run !== null || !chat.ready) return
    input.value = ''
    void chat.send(text)
}

// kima 输入框不管中文输入法，这里保留旧版规则：输入法选字中不发送，Shift+Enter 换行。
function enter(event: KeyboardEvent) {
    if (event.isComposing || event.shiftKey) return
    event.preventDefault()
    submit()
}

// kima 输入框的 modelValue 类型是 string | number | boolean | null，统一转成字符串存。
function onInput(value: string | number | boolean | null) {
    input.value = value == null ? '' : String(value)
}

// 顶栏胶囊：消息区滚动到内容到了顶栏下方（scrollTop 超过内边距）才浮现背景。
function onScroll(event: Event) {
    floated.value = (event.target as HTMLElement).scrollTop > 8
}

// 新消息到来或草稿变长时，消息区滚到底部。
watch(
    () => [chat.history.length, chat.draft],
    () => nextTick(() => list.value?.scrollTo({ top: list.value.scrollHeight })),
)
</script>

<template>
    <m3e-theme :color="SEED" scheme="auto" motion="expressive">
        <div class="shell">
            <!-- 顶部标签模式：顶栏上方一条标签栏（sessions 模组填）；这个模式侧栏隐藏，照 opencode。 -->
            <nav v-if="mode === 'tabs' && ui.tabs.length" class="tabs">
                <component :is="item" v-for="(item, index) in ui.tabs" :key="index" />
            </nav>
            <div class="body">
                <!-- 左侧栏：展开 256px，折叠成 56px 图标栏；内容是 ui.sidebar 槽位。 -->
                <aside v-if="mode === 'sidebar'" class="sidebar" :class="{ 'sidebar--collapsed': collapsed }">
                    <div class="sidebar__content">
                        <component :is="item" v-for="(item, index) in ui.sidebar" :key="index" />
                    </div>
                </aside>
                <main class="main">
                    <!-- 顶栏：透明浮在消息区上，滚出胶囊背景。左 = 基座自己的开关，中 = ui.title，右 = ui.header 和 ui.topbar。 -->
                    <header class="topbar" :class="{ 'topbar--floated': floated }">
                        <div class="topbar__inner">
                            <div class="topbar__side">
                                <KimaButton
                                    v-if="mode === 'sidebar'"
                                    variant="text"
                                    :icon="collapsed ? 'mdi:menu-open' : 'mdi:menu-close'"
                                    :title="collapsed ? '展开侧栏' : '折叠侧栏'"
                                    @click="collapsed = !collapsed"
                                />
                                <KimaButton
                                    variant="text"
                                    :icon="mode === 'sidebar' ? 'mdi:tab' : 'mdi:view-column'"
                                    :title="mode === 'sidebar' ? '切换到顶部标签页' : '切换到侧栏'"
                                    @click="mode = mode === 'sidebar' ? 'tabs' : 'sidebar'"
                                />
                            </div>
                            <div class="topbar__title">
                                <component :is="item" v-for="(item, index) in ui.title" :key="index" />
                            </div>
                            <div class="topbar__side topbar__side--right">
                                <component :is="item" v-for="(item, index) in ui.header" :key="index" />
                                <component :is="item" v-for="(item, index) in ui.topbar" :key="index" />
                            </div>
                        </div>
                    </header>
                    <!-- 主区域：三行网格。平时消息 1fr、输入岛 auto、底部垫层 0；
                         空对话且没有 home 时底部垫层变 1fr，把输入岛顶到垂直居中，行高过渡就是弹簧动效。 -->
                    <div class="stage" :class="{ 'stage--empty': empty && !showHome }">
                        <div v-if="!showHome" ref="list" class="messages" @scroll="onScroll">
                            <template v-for="(message, index) in visible" :key="message.id ?? index">
                                <component :is="renderMessage" v-if="renderMessage" :message="message" />
                                <div v-else class="message" :class="`message--${message.role}`">
                                    {{ messageText(message) }}
                                </div>
                                <component :is="renderFooter" v-if="renderFooter" :message="message" />
                            </template>
                            <template v-if="draft">
                                <component :is="renderMessage" v-if="renderMessage" :message="draft" />
                                <div v-else class="message message--assistant">{{ chat.draft }}</div>
                            </template>
                            <p v-if="chat.error && !chat.error.kind" class="error">{{ chat.error.message }}</p>
                        </div>
                        <!-- 没打开会话且 ui.home 填了组件：home 接管主区域（sessions 模组填）。 -->
                        <div v-else class="home">
                            <component :is="item" v-for="(item, index) in ui.home" :key="index" />
                        </div>
                        <!-- 输入岛：审批卡片（ui.approvals）在上，岛卡片在下。 -->
                        <div v-if="!showHome" class="dock">
                            <div v-if="ui.approvals.length" class="approvals">
                                <component :is="item" v-for="(item, index) in ui.approvals" :key="index" />
                            </div>
                            <form class="composer" @submit.prevent="submit">
                                <KimaInput
                                    class="composer__input"
                                    multiline
                                    grow
                                    :model-value="input"
                                    :placeholder="
                                        chat.ready
                                            ? '输入消息，Enter 发送，Shift+Enter 换行'
                                            : '还没有选择模型，先去设置里选一个'
                                    "
                                    @update:model-value="onInput"
                                    @keydown.enter="enter"
                                />
                                <div class="composer__bar">
                                    <div class="composer__tools">
                                        <component :is="item" v-for="(item, index) in ui.compose" :key="index" />
                                    </div>
                                    <!-- 基座仅有的两个业务按钮：在跑 = 停止（错误色），有文字且 ready = 发送（主色），其余禁用。 -->
                                    <KimaButton
                                        v-if="chat.run !== null"
                                        variant="filled"
                                        danger
                                        icon="mdi:stop"
                                        title="停止"
                                        @click="chat.stop()"
                                    />
                                    <KimaButton
                                        v-else
                                        type="submit"
                                        variant="filled"
                                        icon="mdi:send"
                                        title="发送"
                                        :disabled="!input.trim() || !chat.ready"
                                    />
                                </div>
                            </form>
                        </div>
                        <div class="stage__fill"></div>
                    </div>
                </main>
                <aside v-if="ui.aside.length" class="aside">
                    <component :is="item" v-for="(item, index) in ui.aside" :key="index" />
                </aside>
            </div>
        </div>
    </m3e-theme>
</template>

<style>
* {
    box-sizing: border-box;
}

:root {
    /* M3 动效 token：空间弹簧（带过冲，给侧栏、输入岛停靠这类位置变化），
       标准缓动（给颜色和文字，200ms）。按钮按压的动效 kima 组件自带。 */
    --spring-spatial: cubic-bezier(0.34, 1.56, 0.64, 1);
    --ease-standard: cubic-bezier(0.2, 0, 0, 1);
}

body {
    margin: 0;
    font-family:
        system-ui,
        -apple-system,
        'Segoe UI',
        sans-serif;
    color: var(--kima-on-surface);
    background: var(--kima-surface);
}
</style>

<style scoped>
m3e-theme {
    display: block;
    height: 100vh;
}

.shell {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.tabs {
    display: flex;
    gap: 4px;
    padding: 6px 12px 0;
    overflow-x: auto;
}

.body {
    display: flex;
    flex: 1;
    min-height: 0;
}

.sidebar {
    flex: none;
    width: 256px;
    overflow: hidden;
    transition: width 300ms var(--spring-spatial);
}

.sidebar--collapsed {
    width: 56px;
}

.sidebar__content {
    width: 256px; /* 折叠时内容不重排，只裁掉右边；缩成图标栏由填槽位的模组自己决定 */
    height: 100%;
    padding: 8px;
    overflow-y: auto;
}

.main {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
}

.topbar {
    position: absolute;
    inset: 0 0 auto;
    z-index: 2;
    padding: 8px 12px 0;
    pointer-events: none; /* 透明的顶栏不挡点击，只有里面的胶囊接事件 */
}

.topbar__inner {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 8px;
    height: 48px;
    padding: 0 8px;
    border-radius: 999px;
    pointer-events: auto;
    transition:
        background-color 200ms var(--ease-standard),
        box-shadow 200ms var(--ease-standard);
}

/* 消息滚到顶栏下方，胶囊背景才浮现（surfaceContainerLow）。 */
.topbar--floated .topbar__inner {
    background: var(--kima-surface-container-low);
    box-shadow: 0 1px 8px rgb(0 0 0 / 0.08);
}

.topbar__side {
    display: flex;
    align-items: center;
    gap: 4px;
}

.topbar__side--right {
    justify-content: flex-end;
}

.topbar__title {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 0;
}

.stage {
    display: grid;
    flex: 1;
    min-height: 0;
    grid-template-rows: 1fr auto 0fr;
    transition: grid-template-rows 450ms var(--spring-spatial);
}

/* 空对话且没有 home：底部垫层占一半，输入岛垂直居中。 */
.stage--empty {
    grid-template-rows: 1fr auto 1fr;
}

.messages {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(800px, 100%);
    margin: 0 auto;
    padding: 72px 16px 16px; /* 顶部留出浮动顶栏的高度，内容从它下面滚过 */
    overflow-y: auto;
}

.message {
    max-width: 75%;
    padding: 8px 14px;
    border-radius: 16px;
    white-space: pre-wrap;
    line-height: 1.6;
}

.message--user {
    align-self: flex-end;
    color: var(--kima-on-primary-container);
    background: var(--kima-primary-container);
}

.message--assistant {
    align-self: flex-start;
    background: var(--kima-surface-container-low);
}

.message--tool {
    align-self: flex-start;
    font-size: 13px;
    color: var(--kima-on-surface-variant);
}

.error {
    align-self: flex-start;
    margin: 0;
    color: var(--kima-error);
}

.home {
    display: grid;
    place-items: center;
    min-height: 0;
    padding: 16px;
    overflow-y: auto;
}

/* 输入岛停靠位：审批卡片在上，岛卡片在下，和消息区同宽居中。 */
.dock {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(800px, 100%);
    margin: 0 auto;
    padding: 0 16px 16px;
}

.composer {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px 4px 8px 12px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 28px; /* 容器级大圆角 */
    background: var(--kima-surface-container);
    box-shadow: 0 2px 12px rgb(0 0 0 / 0.06);
}

/* 输入框嵌在岛里：去掉它自带的边框和底色，容器外观由岛提供。 */
.composer :deep(.kima-input) {
    background: transparent;
    border: 0;
    box-shadow: none;
}

.composer__bar {
    display: flex;
    align-items: center;
    gap: 8px;
}

.composer__tools {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.aside {
    width: 280px;
    padding: 16px;
    border-left: 1px solid var(--kima-outline-variant);
    overflow-y: auto;
}
</style>
