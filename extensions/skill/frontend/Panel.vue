<!--
技能（设置页「能力」分类）：照大重构前旧前端 SkillList 的结构重写。
从上到下：一句说明、搜索框、吸顶批量操作条（有未启用的技能时才出现）、分组卡片。
一行一个技能：未启用时左边多一个勾选框，然后是书本图标、名称、说明、来源标签，右边是「阅读」和启用开关。
「阅读」用 KimaDialog 弹窗显示 SKILL.md 正文；列表只带摘要，打开时才调 skill.read 读全文。
调用示例（设置页会自动渲染，扩展不用手写）：
    <component :is="Panel" :api="app.api" :ui="ui" />

没做新建、编辑、删除的原因：当前 extensions/skill/backend.js 只登记了 skill.list / skill.toggle / skill.read，
没有写 SKILL.md 和删目录的动作。旧版技能页的编辑、删除靠旧后端 server/features/skills.js 的 save / remove，
那份实现在扩展化时没有一起搬过来。补这两块要动磁盘（名称校验、Windows 保留名、只允许删自己目录下的文件夹），
是后端能力扩展，不在这次前端重写的范围内；后端补上 skill.save / skill.remove 后，在卡片右侧加回按钮和弹窗即可。
-->
<script setup>
import { computed, defineComponent, h, onMounted, ref, resolveDynamicComponent } from 'vue'
import { BookOpen01Icon, CheckmarkCircle02Icon, EyeIcon } from '@hugeicons/core-free-icons'

const props = defineProps({
    api: { type: Object, required: true },
    ui: { type: Object, required: true },
})
const ui = props.ui
const Icon = ui.Icon

/** @typedef {{ name: string, title: string, description: string, source: string, path: string, enabled: boolean }} SkillEntry */

// kima 组件登记在宿主 app 上，按名字取；必须在渲染函数里调用，才拿得到宿主上下文（同 settings/frontend/ui.js）。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

// 阅读弹窗：KimaDialog 的 open / title / size 直通，正文和底部按钮走默认槽和 footer 槽。
const Dialog = defineComponent({
    props: { open: Boolean, title: String },
    emits: ['update:open'],
    setup: (props, { slots, emit }) => () => h(kima('KimaDialog'), {
        open: props.open, title: props.title, size: 'medium',
        'onUpdate:open': /** @param {boolean} value */ value => emit('update:open', value),
    }, { default: () => slots.default?.(), footer: () => slots.footer?.() }),
})

// 三态全选框：kit 的 Checkbox 没有 indeterminate，这一格直接包 KimaCheckbox。
const SelectAll = defineComponent({
    props: { modelValue: Boolean, indeterminate: Boolean, disabled: Boolean, label: String },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => () => h(kima('KimaCheckbox'), {
        modelValue: props.modelValue, indeterminate: props.indeterminate, disabled: props.disabled, label: props.label,
        'onUpdate:modelValue': /** @param {boolean} value */ value => emit('update:modelValue', value),
    }),
})

/** @type {import('vue').Ref<SkillEntry[] | null>} */
const items = ref(null)                              // null = 还没读完；空数组 = 读完了但没有技能
const failed = ref(false)                            // 读失败时不要显示「还没有安装技能」，那是假的空态
const error = ref('')
const query = ref('')
const busy = ref('')                                 // 正在切换的技能名；'bulk' 表示批量开启
/** @type {import('vue').Ref<Record<string, boolean>>} */
const checked = ref({})                              // 批量选择，键是技能名
/** @type {import('vue').Ref<SkillEntry & { body: string } | null>} */
const reader = ref(null)                             // 阅读弹窗里正在看的技能（含正文）
const readerError = ref('')
const reading = ref('')

const skills = computed(() => items.value ?? [])
const enabledCount = computed(() => skills.value.filter(item => item.enabled).length)
const visible = computed(() => {
    const term = query.value.trim().toLowerCase()
    if (!term) return skills.value
    return skills.value.filter(item => `${item.name} ${item.title} ${item.description} ${item.source}`.toLowerCase().includes(term))
})

// 批量选择只统计当前可见、还没启用的技能：已经启用的没有再「开启」的必要。
const selectable = computed(() => visible.value.filter(item => !item.enabled))
const selected = computed(() => selectable.value.filter(item => checked.value[item.name]).map(item => item.name))
const allChecked = computed(() => selectable.value.length > 0 && selectable.value.every(item => checked.value[item.name]))
const someChecked = computed(() => selectable.value.some(item => checked.value[item.name]))

/** @param {unknown} value */
const message = value => value instanceof Error ? value.message : String(value)

async function load() {
    error.value = ''
    failed.value = false
    try { items.value = /** @type {SkillEntry[]} */ (await props.api.op('skill.list')) }
    catch (item) { error.value = `读取技能失败：${message(item)}`; failed.value = true; items.value = [] }
}

/** @param {SkillEntry} item @param {boolean} enabled */
async function toggle(item, enabled) {
    busy.value = item.name
    error.value = ''
    try {
        items.value = /** @type {SkillEntry[]} */ (await props.api.op('skill.toggle', { name: item.name, enabled }))
        checked.value = {}
    } catch (reason) { error.value = `没能${enabled ? '启用' : '停用'}「${item.name}」：${message(reason)}` }
    finally { busy.value = '' }
}

/** @param {SkillEntry} item */
async function read(item) {
    reader.value = { ...item, body: '' }              // 先把弹窗打开，正文读到再填
    readerError.value = ''
    reading.value = item.name
    try { reader.value = /** @type {SkillEntry & { body: string }} */ (await props.api.op('skill.read', { name: item.name })) }
    catch (reason) { readerError.value = `读取正文失败：${message(reason)}` }
    finally { reading.value = '' }
}

/** @param {boolean} value */
function toggleAll(value) {
    /** @type {Record<string, boolean>} */
    const next = {}
    if (value) for (const item of selectable.value) next[item.name] = true
    checked.value = next
}

/** @param {string} name @param {boolean} value */
function toggleOne(name, value) { checked.value = { ...checked.value, [name]: value } }

// 批量开启：后端只有单个 toggle，逐个提交；中途失败就停，重新读一次让界面回到真实状态。
async function bulkEnable() {
    const names = selected.value
    if (!names.length) return
    busy.value = 'bulk'
    error.value = ''
    try {
        for (const name of names) await props.api.op('skill.toggle', { name, enabled: true })
        await load()
        checked.value = {}
    } catch (reason) { error.value = `批量开启中断：${message(reason)}`; await load() }
    finally { busy.value = '' }
}

onMounted(load)
</script>

<template>
  <p class="ui-hint">技能是写在 SKILL.md 里的操作说明。打开表示交给模型，关闭只是从清单里拿掉，文件不动。</p>
  <div v-if="error" class="skill__error">
    <p class="ui-error" role="alert">{{ error }}</p>
    <ui.Button variant="standard" @click="load">重新读取</ui.Button>
  </div>

  <div class="ui-toolbar skill__toolbar">
    <ui.Search v-model="query" class="skill__search" placeholder="搜索技能" label="搜索技能" />
    <span v-if="items" class="skill__count">{{ skills.length }} 个技能，{{ enabledCount }} 个已启用</span>
  </div>
  <p v-if="!items" class="skill__loading">正在读取技能…</p>
  <ui.Empty
    v-else-if="!visible.length" :icon="BookOpen01Icon"
    :title="failed ? '没能读到技能' : skills.length ? '没有匹配的技能' : '还没有安装技能'"
    :text="failed ? '检查后端是否在运行，然后点上面的「重新读取」' : skills.length ? '换个名字，或者说明里的词试试' : '把带 SKILL.md 的目录放进 skills/、~/.agents/skills/ 或数据目录的 skills/，再回来看看'"
  />

  <template v-else>
    <!-- 吸顶批量条：只列还没启用的技能，全选、计数和按钮都跟着可见列表走。 -->
    <div v-if="selectable.length" class="skill__bulk">
      <SelectAll :model-value="allChecked" :indeterminate="!allChecked && someChecked" :disabled="busy === 'bulk'" label="全选" @update:model-value="toggleAll" />
      <span class="skill__bulk-count">已选 {{ selected.length }} 项</span>
      <span class="skill__bulk-spacer"></span>
      <ui.Button variant="standard" :disabled="!selected.length || busy === 'bulk'" @click="toggleAll(false)">取消选择</ui.Button>
      <ui.Button :disabled="!selected.length || busy === 'bulk'" @click="bulkEnable">
        <Icon :icon="CheckmarkCircle02Icon" :size="16" />{{ busy === 'bulk' ? '开启中…' : `批量开启${selected.length ? ` ${selected.length}` : ''}` }}
      </ui.Button>
    </div>

    <div class="skill__card">
      <div v-for="item in visible" :key="item.name" class="skill__row">
        <ui.Checkbox
          v-if="!item.enabled" :model-value="Boolean(checked[item.name])" :disabled="busy === 'bulk'"
          :aria-label="`选择 ${item.name}`" @update:model-value="toggleOne(item.name, $event)"
        />
        <span class="skill__icon" aria-hidden="true"><Icon :icon="BookOpen01Icon" :size="20" /></span>
        <span class="skill__copy">
          <strong>{{ item.title }}</strong>
          <small>{{ item.description || item.name }}</small>
          <span class="skill__tags">
            <span class="skill__tag">{{ item.source }}</span>
            <span v-if="!item.enabled" class="skill__tag">已关闭</span>
          </span>
        </span>
        <span class="skill__actions">
          <ui.Button variant="standard" :disabled="reading === item.name" :label="`阅读 ${item.title}`" @click="read(item)">
            <Icon :icon="EyeIcon" :size="17" />阅读
          </ui.Button>
          <ui.Switch
            :model-value="item.enabled" :disabled="busy === item.name || busy === 'bulk'"
            :label="`启用 ${item.title}`" @update:model-value="toggle(item, $event)"
          />
        </span>
      </div>
    </div>
  </template>

  <Dialog :open="Boolean(reader)" :title="reader?.title || '技能'" @update:open="reader = $event ? reader : null">
    <div v-if="reader" class="skill__reader">
      <p class="skill__meta">{{ reader.source }} · {{ reader.path }}</p>
      <p v-if="reader.description" class="skill__description">{{ reader.description }}</p>
      <p v-if="readerError" class="ui-error" role="alert">{{ readerError }}</p>
      <pre v-else class="skill__body">{{ reader.body || '正在读取正文…' }}</pre>
    </div>
    <template #footer>
      <ui.Button variant="standard" @click="reader = null">关闭</ui.Button>
    </template>
  </Dialog>
</template>

<style scoped>
/* 搜索框独占一行，计数换到下一行的右端（kit 的 .ui-toolbar 负责 wrap 与间距，这里只摆本页的两块）。 */
.skill__search { flex: 1 1 100%; }
.skill__count { order: 1; width: 100%; color: var(--faint); font-size: 12.5px; line-height: 18px; white-space: nowrap; text-align: right; }
.skill__error { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.skill__error .ui-error { margin: 0; }

.skill__loading {
  margin: 0;
  padding: 32px 20px;
  border-radius: var(--card-radius, 20px);
  background: var(--soft);
  color: var(--faint);
  font-size: 13px;
  text-align: center;
}

/* 批量条吸顶：滚列表时操作不跑掉。 */
.skill__bulk {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: 16px;
  background: var(--bg);
  box-shadow: 0 1px 3px rgba(0, 0, 0, .12);
}
.skill__bulk-count { color: var(--muted); font-size: 13px; line-height: 20px; }
.skill__bulk-spacer { flex: 1; }

/* 卡片和行的几何照旧版 SettingsView：行高 80 上下、内边距 12/20；图标块与设置首页统一 40 / 12。 */
.skill__card { overflow: hidden; border-radius: var(--card-radius, 20px); background: var(--soft); }
.skill__row { display: flex; align-items: center; gap: 16px; padding: 14px 20px; }
.skill__row + .skill__row { border-top: .5px solid var(--line); }

.skill__icon {
  display: grid;
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  place-items: center;
  border-radius: 12px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
}
.skill__copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 2px; }
.skill__copy strong {
  overflow: hidden;
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
  line-height: 24px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.skill__copy small {
  overflow: hidden;
  color: var(--muted);
  font-size: 13px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.skill__tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.skill__tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 8px;
  background: var(--soft-strong);
  color: var(--muted);
  font-size: 12px;
  line-height: 18px;
}
.skill__actions { display: flex; flex: none; align-items: center; gap: 8px; }

.skill__reader { display: flex; min-width: 0; flex-direction: column; gap: 10px; }
.skill__meta { margin: 0; color: var(--faint); font-size: 12px; line-height: 18px; word-break: break-all; }
.skill__description { margin: 0; color: var(--text); font-size: 14px; line-height: 22px; }
/* 正文按原样显示 Markdown 源文：扩展只能 import vue 和图标，拿不到宿主的 Markdown 渲染器。 */
.skill__body {
  margin: 0;
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--soft);
  color: var(--text);
  font-family: inherit;
  font-size: 13.5px;
  line-height: 22px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

@media (max-width: 767px) {
  .skill__row { align-items: flex-start; flex-wrap: wrap; padding: 14px 16px; }
  .skill__actions { width: 100%; justify-content: flex-end; }
  .skill__copy small { overflow: visible; white-space: normal; }
  .skill__count { display: none; }
}
</style>
