<!--
数据管理（设置页「数据设置」分类）：照大重构前旧前端 DataSettings.vue 的结构重写。
上：存储位置——说明会话和配置存在哪里，显示后端数据目录下的 config.json 完整路径。
中：导出配置——先选是否带密钥，再下载 JSON 文件（有密钥的文件会有明显提示）。
下：导入配置——选 JSON 文件，校验是对象后弹确认框，导入会整体替换当前配置；
    脱敏文件里的占位符密钥会换回同名供应商现有的 apiKey。
没有旧版的「配置备份」：当前后端只有一份 config.json，没有备份目录，不造假功能。
调用示例（设置页按 shell.pages 登记后渲染）：
  <Panel :app="app" :ui="ui" />
-->
<script setup>
import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref, resolveDynamicComponent } from 'vue'
import { Download01Icon, HardDriveIcon, Upload01Icon } from '@hugeicons/core-free-icons'

const props = defineProps({
    app: { type: Object, required: true },
    ui: { type: Object, required: true },
})
// 设置页还会带 api / ids / detail / nav：这里不接，也不让它们落到根节点上（根是多个 section，会报 attribute 警告）。
defineOptions({ inheritAttrs: false })
const ui = props.ui
const Icon = ui.Icon
// kima 组件登记在宿主 app 上，按名字取；必须在渲染函数里调用，才拿得到宿主上下文（同 settings/frontend/ui.js）。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 导入确认框：KimaDialog 的 open / title 直通，正文和底部按钮走默认槽和 footer 槽。
const Dialog = defineComponent({
    props: { open: Boolean, title: String },
    emits: ['update:open'],
    setup: (props, { slots, emit }) => () => h(kima('KimaDialog'), {
        open: props.open, title: props.title, size: 'small',
        'onUpdate:open': /** @param {boolean} value */ value => emit('update:open', value),
    }, { default: () => slots.default?.(), footer: () => slots.footer?.() }),
})

/** @type {import('vue').Ref<{ home: string, path: string } | null>} */
const meta = ref(null)
const includeSecrets = ref(false)
const busy = ref(false)
const error = ref('')
const status = ref('')             // 成功提示，放在按钮下面一行，几秒后自动消失
const importOpen = ref(false)
/** @type {import('vue').Ref<Record<string, any> | null>} */
const draft = ref(null)
const fileInput = ref(null)
let statusTimer = 0

/** @param {unknown} item */
const reason = item => item instanceof Error ? item.message : String(item)

/** @param {string} text */
function note(text) {
    status.value = text
    window.clearTimeout(statusTimer)
    statusTimer = window.setTimeout(() => { status.value = '' }, 4000)
}

// 导入确认框里的摘要：几个供应商、几个模型，让用户确认选对了文件。
const summary = computed(() => {
    const config = draft.value
    if (!config) return ''
    const providers = Array.isArray(config.providers) ? config.providers : []
    const models = providers.reduce((sum, provider) => sum + (Array.isArray(provider?.models) ? provider.models.length : 0), 0)
    return `${providers.length} 个供应商，${models} 个模型`
})

async function load() {
    try { meta.value = /** @type {{ home: string, path: string }} */ (await props.app.api.op('data.meta')) }
    catch (item) { error.value = `读取存储位置失败：${reason(item)}` }
}

// --- 导出：拿整份配置写成文件下载；文件名带 masked / full，和旧版一致 ---
async function download() {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try {
        const config = await props.app.api.op('data.export', { secrets: includeSecrets.value })
        const blob = new Blob([JSON.stringify(config, null, 2) + '\n'], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `agent-config-${includeSecrets.value ? 'full' : 'masked'}.json`
        link.click()
        URL.revokeObjectURL(url)
        note(includeSecrets.value ? '配置已导出，包含 API Key' : '配置已导出，已脱敏')
    } catch (item) { error.value = `导出失败：${reason(item)}` } finally { busy.value = false }
}

// --- 导入：先读文件、校验是 JSON 对象，再让用户确认；导入后重新读一次配置好让界面跟上 ---
function chooseFile() { /** @type {HTMLInputElement | null} */ (fileInput.value)?.click() }

/** @param {Event} event */
async function readFile(event) {
    const input = /** @type {HTMLInputElement} */ (event.target)
    const file = input.files?.[0]
    input.value = ''                                       // 同一个文件选第二次也要能触发 change
    if (!file) return
    error.value = ''
    try {
        const config = JSON.parse(await file.text())
        if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('配置文件必须是 JSON 对象')
        draft.value = config
        importOpen.value = true
    } catch (item) { error.value = `导入文件无效：${reason(item)}` }
}

async function confirmImport() {
    if (!draft.value || busy.value) return
    busy.value = true
    error.value = ''
    try {
        await props.app.api.op('data.import', { config: draft.value })
        importOpen.value = false
        draft.value = null
        await load()
        note('配置已导入')
    } catch (item) { error.value = `导入失败：${reason(item)}` } finally { busy.value = false }
}

onMounted(load)
onBeforeUnmount(() => window.clearTimeout(statusTimer))
</script>

<template>
  <p class="ui-hint">配置存在数据目录的 config.json 里，展示主题、模型、扩展开关和界面偏好都在这里；换机器时把这个文件带走就行。</p>
  <p v-if="error" class="ui-error" role="alert">{{ error }}</p>

  <ui.List title="存储位置" note="会话历史、文件快照和工具输出也在这个目录下面。">
    <ui.Row wide :icon="HardDriveIcon" title="配置文件" :description="meta?.path ? '整个工作区的设置都写在这一个文件里' : '正在读取…'">
      <code class="data__path">{{ meta?.path || '—' }}</code>
    </ui.Row>
  </ui.List>

  <ui.List title="导出配置">
    <ui.Row title="包含 API Key 和其他敏感值" description="关闭时导出脱敏配置，供应商密钥会替换成占位符">
      <ui.Switch v-model="includeSecrets" label="包含 API Key 和其他敏感值" />
    </ui.Row>
    <ui.Row title="导出配置文件" :description="includeSecrets ? '导出文件会包含明文密钥，请只保存到可信位置' : '默认导出脱敏配置，适合分享和备份'">
      <ui.Button :disabled="busy" @click="download"><Icon :icon="Download01Icon" :size="16" />导出</ui.Button>
    </ui.Row>
  </ui.List>

  <ui.List title="导入配置">
    <ui.Row wide title="从 JSON 导入" description="导入会整体替换当前配置；脱敏文件会保留同名供应商已有的 API Key">
      <ui.Button :disabled="busy" @click="chooseFile"><Icon :icon="Upload01Icon" :size="16" />选择配置文件</ui.Button>
      <input ref="fileInput" class="data__file" type="file" accept="application/json,.json" @change="readFile" />
    </ui.Row>
  </ui.List>

  <!-- 成功提示：一行柔和的小字，不弹窗。 -->
  <p v-if="status" class="data__note" role="status">{{ status }}</p>

  <!-- 导入确认：说清楚会整体替换，并带上文件摘要。 -->
  <Dialog :open="importOpen" title="导入配置" @update:open="importOpen = $event">
    <p class="data__dialog-text">将导入<template v-if="summary"> {{ summary }}</template>，并整体替换当前配置。</p>
    <p class="data__dialog-hint">这个操作不能撤销。脱敏文件不会覆盖同名供应商已有的 API Key。</p>
    <template #footer>
      <ui.Button variant="standard" :disabled="busy" @click="importOpen = false">取消</ui.Button>
      <ui.Button variant="primary" :disabled="busy" @click="confirmImport">{{ busy ? '导入中…' : '导入' }}</ui.Button>
    </template>
  </Dialog>
</template>

<style scoped>
/* 路径和下载控件：宽行里铺满，等宽字体方便核对。 */
.data__path { overflow-wrap: anywhere; font: 12.5px/1.6 var(--mono); color: var(--muted); }
.data__file { display: none; }
.data__note { margin: 12px 6px 0; color: var(--success); font-size: 13px; line-height: 20px; }
.data__dialog-text { margin: 0 0 8px; color: var(--text); font-size: 14px; line-height: 22px; }
.data__dialog-hint { margin: 0; color: var(--muted); font-size: 13px; line-height: 20px; }
</style>
