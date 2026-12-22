<!--
聊天界面本体，Material 3 骨架。内容区全是 ui 槽位，模组填组件（槽位表见 app.ts 文件头）。
基座只管壳：侧栏折叠、侧栏 ↔ 顶部标签模式切换（都存 localStorage）、窄屏模态抽屉、
输入岛居中 ↔ 底部停靠、发送/停止按钮。主题两套：kima 组件读 --kima-*（applyKimaTheme 从种子色生成），
m3e 组件读 --md-sys-color-*（m3e-theme 从种子色生成），都跟随系统亮暗。
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { applyKimaTheme, KimaButton, KimaIcon, KimaInput } from '@kernel4632/kima'
import '@m3e/web/menu'
import type { M3eMenuElement } from '@m3e/web/menu'
import '@m3e/web/theme' // 注册 m3e-theme 元素：给里面的 m3e 组件生成 --md-sys-color-* 变量
import '@m3e/web/app-bar' // 顶栏直接跟随消息区滚动
import '@m3e/web/drawer-container' // 模态抽屉提供遮罩、焦点约束和背景 inert
import type { M3eDrawerContainerElement } from '@m3e/web/drawer-container'
import { chat, messageText, ui } from './app'

// 主题种子色：kima（--kima-*）和 m3e（--md-sys-color-*）共用这一个来源。
const SEED = '#6750a4'
applyKimaTheme(SEED) // 写入 --kima-* 颜色变量；系统切换亮暗时 kima 自己重算

const input = ref('')
const list = ref<HTMLElement>()
const following = ref(true) // 用户上翻后保持阅读位置，由“回到最新”恢复跟随

// 侧栏折叠和导航模式（sidebar = 左侧栏 / tabs = 顶部标签页）：基座记住，存 localStorage。
const collapsed = ref(localStorage.getItem('agent:sidebar') === 'collapsed')
// 仅一种导航可用时直接展示，保留用户偏好供两种导航恢复后使用。
const preferredMode = ref<'sidebar' | 'tabs'>(localStorage.getItem('agent:nav') === 'tabs' ? 'tabs' : 'sidebar')
const mode = computed(() => {
    if (!ui.tabs.length) return 'sidebar'
    if (!ui.sidebar.length) return 'tabs'
    return preferredMode.value
})
watch(collapsed, value => localStorage.setItem('agent:sidebar', value ? 'collapsed' : 'expanded'))
watch(preferredMode, value => localStorage.setItem('agent:nav', value))

// 窄屏开合是临时状态，不覆盖桌面折叠偏好。抽屉中的槽位始终只有一份。
const more = ref<M3eMenuElement>()
const expanded = ref(false)
const panelWidth = 256 // 计算和渲染使用同一栏宽。
const mainWidth = 600
const width = ref(window.innerWidth)
const height = ref(window.innerHeight)
const navigationOver = computed(() => width.value < mainWidth + panelWidth)
const navigationPinned = computed(
    () => mode.value === 'sidebar' && ui.sidebar.length && !collapsed.value && !navigationOver.value,
)
const detailsOver = computed(() => width.value < mainWidth + panelWidth * (navigationPinned.value ? 2 : 1))
const short = computed(() => height.value < 540)
const inlineTabs = computed(() => short.value && mode.value === 'tabs' && ui.tabs.length > 0)
const shell = ref<HTMLElement>()
const inputLimit = computed(() => Math.min(200, Math.round(height.value * 0.27)))
const activeDrawer = ref<'navigation' | 'details' | null>(null)
const drawer = ref<M3eDrawerContainerElement>()
const navigation = ref<HTMLElement>()
const details = ref<HTMLElement>()
let drawerTrigger: HTMLElement | null = null
const sidebarOpen = computed(
    () =>
        mode.value === 'sidebar' &&
        ui.sidebar.length > 0 &&
        (navigationOver.value ? activeDrawer.value === 'navigation' : !collapsed.value),
)
const asideOpen = computed(() => ui.aside.length > 0 && (!detailsOver.value || activeDrawer.value === 'details'))

let observer: ResizeObserver
watch([navigationOver, detailsOver], closeDrawers)

function toggleDrawer(event: MouseEvent, panel: 'navigation' | 'details') {
    if (panel === 'navigation' && !navigationOver.value) {
        collapsed.value = !collapsed.value // 桌面只有导航栏可折叠。
        return
    }
    drawerTrigger = event.currentTarget as HTMLElement
    activeDrawer.value = activeDrawer.value === panel ? null : panel
}

function onDrawerChange(event: Event) {
    const element = event.currentTarget as M3eDrawerContainerElement
    if (activeDrawer.value === 'navigation' ? !element.start : !element.end) closeDrawers()
}

function closeDrawers() {
    activeDrawer.value = null
}

// 所有开关路径共用焦点规则。等 Vue 和 m3e 都更新后，目标才可聚焦。
watch(activeDrawer, async panel => {
    await nextTick()
    await drawer.value?.updateComplete
    if (activeDrawer.value !== panel) return
    if (panel) {
        const element = panel === 'navigation' ? navigation.value : details.value
        element?.querySelector<HTMLButtonElement>('.drawer__header button')?.focus()
    } else {
        drawerTrigger?.focus()
        drawerTrigger = null
    }
})

// 抽屉展开时焦点可能暂时落在 body。让内层菜单和对话框优先处理 Escape。
function onEscape(event: KeyboardEvent) {
    if (
        !activeDrawer.value ||
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector(':modal, :popover-open')
    )
        return
    closeDrawers()
}

onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
        // 量整个窗口，避免标签移入顶栏后高度增加、反复触发换行。
        width.value = entry.contentRect.width
        height.value = entry.contentRect.height
    })
    observer.observe(shell.value!)
    window.addEventListener('keydown', onEscape)
})
onBeforeUnmount(() => {
    observer.disconnect()
    window.removeEventListener('keydown', onEscape)
})
watch(mode, closeDrawers) // 切换导航模式后不遗留遮罩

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
    const textarea = document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : null
    if (textarea?.classList.contains('composer-textarea')) {
        textarea.style.height = 'auto'
        textarea.style.height = `${Math.min(textarea.scrollHeight, inputLimit.value)}px`
    }
}

// 距离底部 80px 内继续跟随。
function onScroll(event: Event) {
    const element = event.target as HTMLElement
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
        closeDrawers() // 切换会话后收起手机导航
        void nextTick(scrollToLatest)
    },
)
</script>

<template>
    <m3e-theme :color="SEED" scheme="auto" motion="expressive">
        <div ref="shell" class="shell">
            <!-- 旋转屏幕时移动现有标签，保留排序、菜单和滚动状态。 -->
            <Teleport v-if="mode === 'tabs' && ui.tabs.length" defer to="#bar-title" :disabled="!inlineTabs">
                <nav class="tabs" aria-label="会话标签">
                    <component :is="item" v-for="(item, index) in ui.tabs" :key="index" />
                </nav>
            </Teleport>
            <m3e-drawer-container
                ref="drawer"
                class="body"
                :start="sidebarOpen"
                :end="asideOpen"
                :style="{ '--panel-width': `${panelWidth}px` }"
                :start-mode="navigationOver ? 'over' : 'side'"
                :end-mode="detailsOver ? 'over' : 'side'"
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
                    <div v-if="navigationOver" class="drawer__header">
                        <span>导航</span>
                        <KimaButton
                            variant="text"
                            icon="hugeicons:cancel-01"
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
                    <!-- 低频操作收入更多菜单，标题独占中间的剩余空间。 -->
                    <m3e-app-bar :for="showHome ? 'home' : 'messages'" :centered="!inlineTabs">
                        <div slot="leading" class="topbar__side">
                            <KimaButton
                                v-if="mode === 'sidebar' && ui.sidebar.length"
                                variant="text"
                                :icon="sidebarOpen ? 'hugeicons:sidebar-left' : 'hugeicons:menu-01'"
                                :title="sidebarOpen ? '收起侧栏' : '展开侧栏'"
                                :aria-label="sidebarOpen ? '收起侧栏' : '展开侧栏'"
                                :aria-expanded="sidebarOpen"
                                aria-controls="navigation"
                                @click="toggleDrawer($event, 'navigation')"
                            />
                            <KimaButton
                                v-if="detailsOver && ui.aside.length"
                                variant="text"
                                icon="hugeicons:sidebar-right"
                                title="打开详情"
                                aria-label="打开详情"
                                :aria-expanded="asideOpen"
                                aria-controls="details"
                                @click="toggleDrawer($event, 'details')"
                            />
                        </div>
                        <div id="bar-title" slot="title" class="topbar__title">
                            <component :is="item" v-for="(item, index) in ui.title" :key="index" />
                        </div>
                        <div slot="trailing" class="topbar__side">
                            <component :is="item" v-for="(item, index) in ui.header" :key="index" />
                            <component :is="item" v-for="(item, index) in ui.topbar" :key="index" />
                            <template v-if="ui.menu.length || (ui.tabs.length && ui.sidebar.length)">
                                <KimaButton
                                    variant="text"
                                    icon="hugeicons:more-horizontal"
                                    title="更多"
                                    aria-label="更多"
                                    aria-haspopup="menu"
                                    aria-controls="more"
                                    :aria-expanded="expanded"
                                    @click="more?.toggle($event.currentTarget as HTMLElement)"
                                />
                                <m3e-menu id="more" ref="more" @toggle="expanded = more?.isOpen ?? false">
                                    <m3e-menu-item
                                        v-if="ui.tabs.length && ui.sidebar.length"
                                        @click="preferredMode = mode === 'sidebar' ? 'tabs' : 'sidebar'"
                                    >
                                        <KimaIcon
                                            slot="icon"
                                            :icon="mode === 'sidebar' ? 'hugeicons:browser' : 'hugeicons:sidebar-left'"
                                            :size="20"
                                        />
                                        {{ mode === 'sidebar' ? '切换到顶部标签页' : '切换到侧栏' }}
                                    </m3e-menu-item>
                                    <component :is="item" v-for="(item, index) in ui.menu" :key="index" />
                                </m3e-menu>
                            </template>
                        </div>
                    </m3e-app-bar>
                    <!-- 主区域：消息区占据剩余高度，输入区自然位于底部。 -->
                    <div class="stage">
                        <div v-if="!showHome" id="messages" ref="list" class="messages" @scroll="onScroll">
                            <template v-for="(message, index) in visible" :key="message.id ?? index">
                                <component :is="renderMessage" v-if="renderMessage" :message="message" />
                                <div v-else class="message" :class="{ 'message--user': message.role === 'user' }">
                                    {{ messageText(message) }}
                                </div>
                                <component :is="renderFooter" v-if="renderFooter" :message="message" />
                            </template>
                            <template v-if="draft">
                                <component :is="renderMessage" v-if="renderMessage" :message="draft" draft />
                                <div v-else class="message">{{ chat.draft }}</div>
                            </template>
                            <p v-if="chat.error && !chat.error.kind" class="error">{{ chat.error.message }}</p>
                        </div>
                        <!-- 没打开会话且 ui.home 填了组件：home 接管主区域（sessions 模组填）。 -->
                        <div v-else id="home" class="home">
                            <component :is="item" v-for="(item, index) in ui.home" :key="index" />
                        </div>
                        <!-- 审批在输入框上方，发送和停止位于工具行末尾。 -->
                        <div v-if="!showHome" class="dock">
                            <KimaButton
                                v-if="!following"
                                class="latest"
                                variant="tonal"
                                icon="hugeicons:arrow-down-02"
                                @click="scrollToLatest"
                                >回到最新</KimaButton
                            >
                            <div v-if="ui.approvals.length" class="approvals">
                                <component :is="item" v-for="(item, index) in ui.approvals" :key="index" />
                            </div>
                            <form @submit.prevent="submit">
                                <component v-if="ui.composerLayout[0]" :is="ui.composerLayout[0]">
                                    <template #input>
                                        <textarea
                                            class="composer-textarea"
                                            :value="input"
                                            :placeholder="chat.ready ? '输入消息' : '请先选择模型'"
                                            rows="1"
                                            @input="onInput(($event.target as HTMLTextAreaElement).value)"
                                            @keydown.enter="enter"
                                        />
                                    </template>
                                    <template #submit>
                                        <KimaButton
                                            v-if="chat.run !== null"
                                            variant="filled"
                                            danger
                                            icon="hugeicons:stop"
                                            title="停止"
                                            aria-label="停止生成"
                                            @click="chat.stop()"
                                        />
                                        <KimaButton
                                            v-else
                                            type="submit"
                                            variant="filled"
                                            icon="hugeicons:arrow-up-01"
                                            title="发送"
                                            aria-label="发送消息"
                                            :disabled="!input.trim() || !chat.ready"
                                        />
                                    </template>
                                </component>
                                <template v-else>
                                    <KimaInput
                                        :model-value="input"
                                        :placeholder="chat.ready ? '输入消息' : '请先选择模型'"
                                        @update:model-value="onInput"
                                        @keydown.enter="enter"
                                    />
                                    <KimaButton
                                        v-if="chat.run !== null"
                                        variant="filled"
                                        danger
                                        icon="hugeicons:stop"
                                        title="停止"
                                        aria-label="停止生成"
                                        @click="chat.stop()"
                                    />
                                    <KimaButton
                                        v-else
                                        type="submit"
                                        variant="filled"
                                        icon="hugeicons:sent"
                                        title="发送"
                                        aria-label="发送消息"
                                        :disabled="!input.trim() || !chat.ready"
                                    />
                                </template>
                            </form>
                        </div>
                    </div>
                </main>
                <aside v-if="ui.aside.length" id="details" ref="details" slot="end" class="aside" aria-label="会话详情">
                    <div v-if="detailsOver" class="drawer__header">
                        <span>会话详情</span>
                        <KimaButton
                            variant="text"
                            icon="hugeicons:cancel-01"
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
.composer-textarea {
    display: block;
    height: 52px;
    overflow-y: auto;
}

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
    --m3e-drawer-container-width: min(var(--panel-width), calc(100vw - 56px));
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
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    height: 100%;
    overflow: hidden;
    container-type: inline-size;
}

.topbar__side {
    display: flex;
    align-items: center;
    gap: 4px;
}

.topbar__title {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.topbar__title:has(.tabs) {
    display: flex;
    align-items: center;
    gap: 4px;
}

.topbar__title .tabs {
    order: -1;
    flex: 1;
    padding: 0;
}

.stage {
    --gutter: max(clamp(12px, 4cqi, 32px), (100cqi - 752px) / 2);
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

.messages {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 20px;
    width: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: 20px var(--gutter) 24px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    overflow-wrap: anywhere;
}

/* 模组根节点保留自然高度，长消息由列表滚动。 */
.messages > * {
    flex-shrink: 0;
}

.message {
    white-space: pre-wrap;
}

.message--user {
    align-self: flex-end;
    max-width: 75%;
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

/* 输入区和消息区同宽居中。 */
.dock {
    display: flex;
    flex-direction: column;
    margin-inline: var(--gutter);
    padding-bottom: max(clamp(6px, 2dvh, 20px), env(safe-area-inset-bottom));
    min-height: 0;
    max-height: 100%;
    overflow-y: auto;
}

.dock :deep(form) {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.latest {
    margin-bottom: 8px;
    align-self: center;
    flex-shrink: 0;
}

.approvals:has(> *) {
    margin-bottom: 8px;
    min-height: 0;
    overflow-y: auto;
}

.aside {
    width: var(--m3e-drawer-container-width);
    padding: 16px;
    overflow-y: auto;
}

.drawer__header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px 4px;
}
</style>
