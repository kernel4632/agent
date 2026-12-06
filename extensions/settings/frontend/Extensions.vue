<!--
扩展页：照大重构前旧前端 ExtensionList.vue 的结构重写——说明段 → 单张分组卡片，
每行是「图标 + 名字版本 + 描述 + 标签（状态 / 有无界面）+ 重载钮 + 开关」，加载失败的整行标红。
开关走 settings.toggle；「重载」用当前开关状态再调一次同一个 op —— 加载器每次 toggle 都会重新扫描并整体启动
（Loader.toggle → Loader.start），效果等同旧版的单扩展重载，只是会把全部扩展一起重新织入。
壳和设置页自己锁住开关：关掉之后就没有入口再打开它们了，要关请改 config.json。
调用示例（设置页分类组件）：<Extensions :api="app.api" :ui="ui" />
-->
<script setup>
import { computed, onMounted, ref } from 'vue'
import { Alert02Icon, PuzzleIcon, RefreshIcon } from '@hugeicons/core-free-icons'

const props = defineProps({ api: { type: Object, required: true }, ui: { type: Object, required: true } })
const ui = props.ui
const Icon = ui.Icon

/** @typedef {{ name: string, version?: string, error?: string, description?: string, url?: string }} ExtEntry */
/** @type {import('vue').Ref<Array<ExtEntry> | null>} */
const items = ref(null)
const busy = ref('')
const error = ref('')
const reloaded = ref(false)                              // 重载过：界面类扩展的变化要刷新页面才完整生效

async function load() { items.value = await props.api.op('settings.extensions') }

// --- 开关：加载器会把依赖它的扩展一起停掉 ---
/** @param {ExtEntry} item @param {boolean} enabled */
async function toggle(item, enabled) {
    busy.value = item.name
    error.value = ''
    try {
        await props.api.op('settings.toggle', { name: item.name, enabled })
        await load()
    } catch (item) { error.value = item instanceof Error ? item.message : String(item) }
    finally { busy.value = '' }
}

// --- 重载：原样再 toggle 一次，让加载器重新扫描、重新启动全部扩展 ---
/** @param {ExtEntry} item */
async function restart(item) {
    reloaded.value = true
    await toggle(item, !off(item))
}

/** @param {ExtEntry} item */
const off = item => item.error === '已关闭'
// 壳和设置页在这里锁住，要关请改 config.json（旧版 ExtensionList 同样的保护）。
/** @param {ExtEntry} item */
const locked = item => item.name === 'shell' || item.name === 'settings'
/** @param {ExtEntry} item */
const state = item => off(item) ? '已关闭' : item.error ? item.error : '运行中'
/** @param {ExtEntry} item */
const tone = item => off(item) ? 'is-off' : item.error ? 'is-error' : 'is-on'
const sorted = computed(() => [...(items.value ?? [])].sort((a, b) => a.name.localeCompare(b.name)))

function reload() { location.reload() }

onMounted(load)
</script>

<template>
  <section class="extension-page" aria-label="扩展">
    <header class="extension-head">
      <p>扩展放在项目的 extensions/ 或 ~/.agents/extensions/ 里。关闭会立刻拔出它注入的工具、动作和界面；代码改动后点「重载」生效。</p>
    </header>

    <p v-if="error" class="ui-error" role="alert">{{ error }}</p>
    <div v-if="reloaded" class="extension-reload">
      <span>界面类扩展的变化要刷新页面后才完整生效。</span>
      <ui.Button variant="text" @click="reload"><Icon :icon="RefreshIcon" :size="16" />刷新</ui.Button>
    </div>

    <p v-if="!items" class="extension-empty">正在读取扩展…</p>
    <p v-else-if="!sorted.length" class="extension-empty">还没有扩展。</p>

    <div v-else class="extension-card">
      <div v-for="item in sorted" :key="item.name" class="extension-row" :class="{ 'is-error': item.error && !off(item) }">
        <span class="extension-row__icon" aria-hidden="true"><Icon :icon="item.error ? Alert02Icon : PuzzleIcon" :size="20" /></span>
        <span class="extension-row__copy">
          <strong>{{ item.name }}<small v-if="item.version" class="extension-row__version">{{ item.version }}</small></strong>
          <small v-if="item.description">{{ item.description }}</small>
          <span class="extension-row__tags">
            <span class="extension-tag" :class="tone(item)">{{ state(item) }}</span>
            <span v-if="item.url" class="extension-tag">有界面</span>
          </span>
        </span>
        <span class="extension-row__actions">
          <ui.Button variant="text" :disabled="busy === item.name || off(item)" @click="restart(item)"><Icon :icon="RefreshIcon" :size="16" />重载</ui.Button>
          <ui.Switch
            :model-value="!off(item)" :disabled="busy === item.name || locked(item)"
            :label="`启用 ${item.name}`" @update:model-value="toggle(item, $event)"
          />
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* 旧版 ExtensionList.scss：说明段 + 单张圆角分组卡片，行间细线。 */
.extension-page { display: flex; flex-direction: column; gap: 16px; }
.extension-head p { margin: 0; color: var(--muted); font-size: 14px; line-height: 22px; }
.extension-reload { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 10px 10px 16px; border-radius: 16px; background: color-mix(in srgb, var(--accent) 10%, transparent); font-size: 13px; }

.extension-card { overflow: hidden; border-radius: var(--card-radius, 20px); background: var(--soft); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
.extension-row { display: flex; align-items: center; gap: 16px; padding: 14px 20px; }
.extension-row + .extension-row { border-top: .5px solid var(--line); }
.extension-row__icon {
  display: grid; width: 40px; height: 40px; flex: 0 0 40px; place-items: center;
  border-radius: 12px; background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent);
}
.extension-row.is-error .extension-row__icon { background: color-mix(in srgb, var(--danger) 14%, transparent); color: var(--danger); }
.extension-row__copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 2px; }
.extension-row__copy strong { color: var(--text); font-size: 16px; font-weight: 600; line-height: 24px; }
.extension-row__copy strong small { color: var(--muted); font-size: 12px; font-weight: 400; }
/* 版本号跟名字隔一个空格：小字直接贴在 strong 里会粘住名字（旧版是「名字 版本」）。 */
.extension-row__version { margin-left: 6px; }
.extension-row__copy > small { overflow: hidden; color: var(--muted); font-size: 13px; line-height: 20px; text-overflow: ellipsis; white-space: nowrap; }
.extension-row__tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.extension-row__actions { display: flex; flex: none; align-items: center; gap: 4px; }

.extension-tag { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 8px; background: var(--soft-strong); color: var(--muted); font-size: 12px; line-height: 18px; }
.extension-tag.is-on { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
.extension-tag.is-off { color: var(--faint); }
.extension-tag.is-error { background: color-mix(in srgb, var(--danger) 12%, transparent); color: var(--danger); }

.extension-empty { margin: 0; padding: 32px 20px; border-radius: var(--card-radius, 20px); background: var(--soft); color: var(--muted); text-align: center; font-size: 14px; line-height: 22px; }

@media (max-width: 767px) {
  .extension-row { align-items: flex-start; flex-wrap: wrap; padding: 14px 16px; }
  .extension-row__actions { width: 100%; justify-content: flex-end; }
}
</style>
