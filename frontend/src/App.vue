<!--
聊天界面本体，Material 3 骨架。内容区全是 ui 槽位，模组填组件（槽位表见 app.ts 文件头）。
基座只管壳：侧栏折叠、侧栏 ↔ 顶部标签模式切换（都存 localStorage）、窄屏模态抽屉、
输入岛居中 ↔ 底部停靠、发送/停止按钮。主题两套：kima 组件读 --kima-*（applyKimaTheme 从种子色生成），
m3e 组件读 --md-sys-color-*（m3e-theme 从种子色生成），都跟随系统亮暗。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { applyKimaTheme, KimaButton, KimaInput } from '@kernel4632/kima'
import '@m3e/web/theme' // 注册 m3e-theme 元素：给里面的 m3e 组件生成 --md-sys-color-* 变量
import '@m3e/web/drawer-container' // 模态抽屉提供遮罩、焦点约束和背景 inert
import type { M3eDrawerContainerElement } from '@m3e/web/drawer-container'
import { chat, messageText, ui } from './app'

// 主题种子色：kima（--kima-*）和 m3e（--md-sys-color-*）共用这一个来源。
const SEED = '#6750a4'
applyKimaTheme(SEED) // 写入 --kima-* 颜色变量；系统切换亮暗时 kima 自己重算

const input = ref('')
const list = ref<HTMLElement>()
const floated = ref(false) // 顶栏胶囊背景：消息区滚过顶栏下方才浮现
const following = ref(true) // 用户上翻后保持阅读位置，由“回到最新”恢复跟随

// 侧栏折叠和导航模式（sidebar = 左侧栏 / tabs = 顶部标签页）：基座记住，存 localStorage。
const collapsed = ref(localStorage.getItem('agent:sidebar') === 'collapsed')
const mode = ref<'sidebar' | 'tabs'>(localStorage.getItem('agent:nav') === 'tabs' ? 'tabs' : 'sidebar')
watch(collapsed, value => localStorage.setItem('agent:sidebar', value ? 'collapsed' : 'expanded'))
watch(mode, value => localStorage.setItem('agent:nav', value))

// 窄屏开合是临时状态，不覆盖桌面折叠偏好。抽屉中的槽位始终只有一份。
const compactViewport = window.matchMedia('(max-width: 899px)')
const compact = ref(compactViewport.matches)
const navigationOpen = ref(false)
const detailsOpen = ref(false)
const drawer = ref<M3eDrawerContainerElement>()
const navigation = ref<HTMLElement>()
const details = ref<HTMLElement>()
let drawerTrigger: HTMLElement | null = null
const sidebarOpen = computed(
    () => mode.value === 'sidebar' && (compact.value ? navigationOpen.value : !collapsed.value),
)
const asideOpen = computed(() => ui.aside.length > 0 && (!compact.value || detailsOpen.value))

function onViewportChange(event: MediaQueryListEvent) {
    compact.value = event.matches // 断点变化时关闭临时抽屉，避免遮住新尺寸的内容
    navigationOpen.value = false
    detailsOpen.value = false
}

async function openDrawer(target: HTMLElement, panel: 'navigation' | 'details') {
    if ((panel === 'navigation' && navigationOpen.value) || (panel === 'details' && detailsOpen.value)) {
        await closeDrawers() // 再次点开按钮时按关闭处理
        return
    }
    drawerTrigger = target // 关闭时回到实际打开抽屉的按钮
    navigationOpen.value = panel === 'navigation'
    detailsOpen.value = panel === 'details'
    await nextTick()
    await drawer.value?.updateComplete // 等待 m3e 解除焦点陷阱的禁用状态
    if (navigationOpen.value || detailsOpen.value) {
        const element = panel === 'navigation' ? navigation.value : details.value
        element?.querySelector<HTMLButtonElement>('.drawer__header button')?.focus()
    }
}

function toggleSidebar(event: MouseEvent) {
    if (compact.value) {
        void openDrawer(event.currentTarget as HTMLElement, 'navigation')
    } else collapsed.value = !collapsed.value // 桌面继续保存用户折叠偏好
}

function toggleDetails(event: MouseEvent) {
    void openDrawer(event.currentTarget as HTMLElement, 'details')
}

function onDrawerChange(event: Event) {
    const element = event.currentTarget as M3eDrawerContainerElement
    if (!compact.value) return // 桌面开合由持久化偏好控制
    if (!element.start && !element.end && (navigationOpen.value || detailsOpen.value)) {
        void closeDrawers() // 遮罩已先关闭 m3e 状态，再同步 Vue 并归还焦点
    } else if ((element.start && navigationOpen.value) || (element.end && detailsOpen.value)) {
        const panel = element.start ? navigation.value : details.value
        panel?.querySelector<HTMLButtonElement>('.drawer__header button')?.focus()
    }
}

async function closeDrawers() {
    if (!navigationOpen.value && !detailsOpen.value) return
    navigationOpen.value = false
    detailsOpen.value = false
    const trigger = drawerTrigger
    drawerTrigger = null
    await nextTick()
    await drawer.value?.updateComplete // 等待 m3e 移除主区域 inert 后再恢复焦点
    if (!navigationOpen.value && !detailsOpen.value) trigger?.focus()
}

// 抽屉展开时焦点可能暂时落在 body。让内层菜单和对话框优先处理 Escape。
function onEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector(':modal, :popover-open')) return
    void closeDrawers()
}

onMounted(() => {
    compactViewport.addEventListener('change', onViewportChange)
    window.addEventListener('keydown', onEscape)
})
onBeforeUnmount(() => {
    compactViewport.removeEventListener('change', onViewportChange)
    window.removeEventListener('keydown', onEscape)
})
watch(mode, closeDrawers) // 切换导航模式后不遗留遮罩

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

// 消息开始滚动后加强顶栏层级，距离底部 80px 内继续跟随。
function onScroll(event: Event) {
    const element = event.target as HTMLElement
    floated.value = element.scrollTop > 8
    following.value = element.scrollHeight - element.scrollTop - element.clientHeight < 80
}

function scrollToLatest() {
    following.value = true // 用户明确回到末尾后，继续跟随流式输出
    list.value?.scrollTo({ top: list.value.scrollHeight })
}

// 新消息仅在接近底部时跟随，用户阅读前文时不抢滚动位置。
watch(
    () => [chat.history.length, chat.draft],
    () => {
        if (following.value)
            void nextTick(() => {
                if (following.value) scrollToLatest() // 等待渲染期间用户上翻时仍保留阅读位置
            })
    },
)
watch(
    () => chat.current,
    () => {
        void closeDrawers() // 切换会话后收起手机导航
        floated.value = false // 切换会话从该会话最新内容开始
        void nextTick(scrollToLatest)
    },
)
</script>

<template>
    <m3e-theme :color="SEED" scheme="auto" motion="expressive">
        <div class="shell">
            <!-- 顶部标签模式：顶栏上方一条标签栏（sessions 模组填）；这个模式侧栏隐藏，照 opencode。 -->
            <nav v-if="mode === 'tabs' && ui.tabs.length" class="tabs" aria-label="会话标签">
                <component :is="item" v-for="(item, index) in ui.tabs" :key="index" />
            </nav>
            <m3e-drawer-container
                ref="drawer"
                class="body"
                :start="sidebarOpen"
                :end="asideOpen"
                :start-mode="compact ? 'over' : 'side'"
                :end-mode="compact ? 'over' : 'side'"
                @change.self="onDrawerChange"
            >
                <!-- 完整收起侧栏，避免把模组的文字和可聚焦按钮裁成半截。 -->
                <aside
                    v-if="mode === 'sidebar' && ui.sidebar.length"
                    id="navigation"
                    ref="navigation"
                    slot="start"
                    class="sidebar"
                    aria-label="侧栏导航"
                >
                    <div v-if="compact" class="drawer__header">
                        <span>导航</span>
                        <KimaButton
                            variant="text"
                            icon="mdi:close"
                            title="关闭导航"
                            aria-label="关闭导航"
                            @click="closeDrawers"
                        />
                    </div>
                    <div class="sidebar__content">
                        <component :is="item" v-for="(item, index) in ui.sidebar" :key="index" />
                    </div>
                </aside>
                <main class="main">
                    <!-- 顶栏独立占单行，标题省略，额外操作横向滚动。 -->
                    <header class="topbar" :class="{ 'topbar--floated': floated }">
                        <div class="topbar__inner">
                            <div class="topbar__side">
                                <KimaButton
                                    v-if="mode === 'sidebar' && ui.sidebar.length"
                                    variant="text"
                                    :icon="sidebarOpen ? 'mdi:menu-open' : 'mdi:menu'"
                                    :title="sidebarOpen ? '收起侧栏' : '展开侧栏'"
                                    :aria-label="sidebarOpen ? '收起侧栏' : '展开侧栏'"
                                    :aria-expanded="sidebarOpen"
                                    aria-controls="navigation"
                                    @click="toggleSidebar"
                                />
                                <KimaButton
                                    v-if="ui.tabs.length && ui.sidebar.length"
                                    variant="text"
                                    :icon="mode === 'sidebar' ? 'mdi:tab' : 'mdi:view-column'"
                                    :title="mode === 'sidebar' ? '切换到顶部标签页' : '切换到侧栏'"
                                    :aria-label="mode === 'sidebar' ? '切换到顶部标签页' : '切换到侧栏'"
                                    @click="mode = mode === 'sidebar' ? 'tabs' : 'sidebar'"
                                />
                                <KimaButton
                                    v-if="compact && ui.aside.length"
                                    variant="text"
                                    icon="mdi:dock-right"
                                    title="打开详情"
                                    aria-label="打开详情"
                                    :aria-expanded="asideOpen"
                                    aria-controls="details"
                                    @click="toggleDetails"
                                />
                            </div>
                            <div v-if="ui.title.length" class="topbar__title">
                                <component :is="item" v-for="(item, index) in ui.title" :key="index" />
                            </div>
                            <div v-if="ui.header.length || ui.topbar.length" class="topbar__side topbar__side--right">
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
                            <KimaButton
                                v-if="!following"
                                class="latest"
                                variant="tonal"
                                icon="mdi:arrow-down"
                                @click="scrollToLatest"
                                >回到最新</KimaButton
                            >
                            <div v-if="ui.approvals.length" class="approvals">
                                <component :is="item" v-for="(item, index) in ui.approvals" :key="index" />
                            </div>
                            <form class="composer" @submit.prevent="submit">
                                <KimaInput
                                    class="composer__input"
                                    multiline
                                    grow
                                    :rows="2"
                                    :max-height="200"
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
                                        aria-label="停止生成"
                                        @click="chat.stop()"
                                    />
                                    <KimaButton
                                        v-else
                                        class="composer__send"
                                        type="submit"
                                        variant="filled"
                                        icon="mdi:send"
                                        title="发送"
                                        aria-label="发送消息"
                                        :disabled="!input.trim() || !chat.ready"
                                    />
                                </div>
                            </form>
                        </div>
                        <div class="stage__fill"></div>
                    </div>
                </main>
                <aside v-if="ui.aside.length" id="details" ref="details" slot="end" class="aside" aria-label="会话详情">
                    <div v-if="compact" class="drawer__header">
                        <span>会话详情</span>
                        <KimaButton
                            variant="text"
                            icon="mdi:close"
                            title="关闭详情"
                            aria-label="关闭详情"
                            @click="closeDrawers"
                        />
                    </div>
                    <component :is="item" v-for="(item, index) in ui.aside" :key="index" />
                </aside>
            </m3e-drawer-container>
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
        'PingFang SC',
        'Hiragino Sans GB',
        'Microsoft YaHei',
        'Noto Sans CJK SC',
        sans-serif;
    font-size: 1rem;
    line-height: 1.5;
    color: var(--kima-on-surface);
    background: var(--kima-surface);
}

@media (prefers-reduced-motion: reduce) {
    :root {
        --kima-duration-base: 0ms !important; /* Kima 的 JS 高度动画读取根元素时长 */
    }
}
</style>

<style scoped>
m3e-theme {
    display: block;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
}

.shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-width: 0;
    background: var(--kima-surface);
}

.tabs {
    display: flex;
    gap: 4px;
    padding: 6px 12px 0;
    overflow-x: auto;
    flex-shrink: 0;
    scrollbar-width: thin;
}

.body {
    flex: 1;
    min-height: 0;
    --m3e-drawer-container-width: 256px;
    --m3e-drawer-container-color: var(--kima-surface-container-low);
    --m3e-modal-drawer-container-color: var(--kima-surface-container);
}

.sidebar {
    display: flex;
    flex-direction: column;
    width: var(--m3e-drawer-container-width);
    min-height: 0;
}

.sidebar__content {
    flex: 1;
    min-height: 0;
    padding: 12px 10px;
    overflow-y: auto;
}

.main {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    overflow: hidden;
    border: 1px solid var(--kima-outline-variant);
    border-bottom: 0;
    border-radius: 24px 24px 0 0;
    background: var(--kima-surface);
}

.topbar {
    position: relative;
    flex-shrink: 0;
    z-index: 2;
    padding: 4px 16px;
}

.topbar__inner {
    display: grid;
    grid-template-columns: 1fr minmax(0, 36%) 1fr;
    align-items: center;
    gap: 8px;
    height: 48px;
    padding: 0 8px;
    border-radius: 24px;
    transition: background-color 200ms var(--ease-standard);
}

/* 消息滚到顶栏下方，胶囊背景才浮现（surfaceContainerLow）。 */
.topbar--floated .topbar__inner {
    background: var(--kima-surface-container-low);
}

.topbar__side {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.topbar__side--right {
    grid-column: 3;
    justify-content: flex-end;
    justify-self: end;
    overflow-x: auto;
    scrollbar-width: thin;
}

.topbar__side :deep(button) {
    flex-shrink: 0;
}

.topbar__side--right > :deep(*) {
    flex-shrink: 0;
}

.topbar__title {
    grid-column: 2;
    display: flex;
    justify-self: center;
    align-items: center;
    justify-content: center;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.4;
}

.topbar__title > :deep(*) {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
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
    gap: 20px;
    width: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: 20px max(24px, calc((100% - 752px) / 2)) 24px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
    overflow-wrap: anywhere;
}

/* 模组消息组件是槽位根节点，固定自然高度，长消息由消息区滚动承载。 */
.messages > :deep(*) {
    flex: 0 0 auto;
}

.message {
    flex-shrink: 0;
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
    align-self: stretch;
    max-width: 100%;
    padding: 0;
    border-radius: 0;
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
    padding: 24px;
    overflow-y: auto;
}

/* 输入岛停靠位：审批卡片在上，岛卡片在下，和消息区同宽居中。 */
.dock {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(800px, 100%);
    margin: 0 auto;
    padding: 0 24px max(20px, env(safe-area-inset-bottom));
    min-height: 0;
    max-height: 100%;
    overflow-y: auto;
}

.latest {
    align-self: center;
    flex-shrink: 0;
}

.approvals {
    min-height: 0;
    overflow-y: auto;
}

.composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--kima-outline-variant);
    border-radius: 28px; /* 容器级大圆角 */
    background: var(--kima-surface-container);
    transition:
        border-color 200ms var(--ease-standard),
        box-shadow 200ms var(--ease-standard);
}

.composer:focus-within {
    border-color: var(--kima-primary);
    box-shadow: 0 0 0 1px var(--kima-primary);
}

/* 输入框嵌在岛里：去掉它自带的边框和底色，容器外观由岛提供。 */
.composer :deep(.kima-input) {
    background: transparent;
    border: 0;
    box-shadow: none;
}

.composer__input :deep(textarea) {
    font-size: 1rem;
    line-height: 1.6;
}

.composer__bar {
    display: flex;
    align-items: center;
    gap: 8px;
}

.composer__send:disabled {
    color: var(--kima-on-surface-variant);
    background: var(--kima-surface-container-highest);
    opacity: 0.72;
}

.composer__tools {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex-wrap: wrap;
}

.aside {
    width: var(--m3e-drawer-container-width);
    padding: 16px;
    border-left: 1px solid var(--kima-outline-variant);
    overflow-y: auto;
    background: var(--kima-surface-container-low);
}

.drawer__header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px 4px;
    font-size: 16px;
    font-weight: 600;
}

@media (max-width: 899px) {
    .main {
        border: 0;
        border-radius: 0;
    }

    .sidebar,
    .aside {
        width: min(320px, calc(100vw - 56px));
    }

    .body {
        --m3e-drawer-container-width: min(320px, calc(100vw - 56px));
    }

    .topbar {
        padding: 4px 8px;
    }

    .topbar__inner {
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 4px 8px;
        padding: 0;
    }

    .topbar__side :deep(.kima-button) {
        min-width: 44px;
        min-height: 44px;
    }

    .topbar__title {
        justify-content: flex-start;
    }

    .messages {
        padding: 16px 16px 20px;
    }

    .dock {
        padding: 0 12px max(12px, env(safe-area-inset-bottom));
    }

    .composer {
        border-radius: 24px;
        padding: 8px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .stage,
    .topbar__inner,
    .composer {
        transition: none;
    }
}
</style>
