/*
设置页的一套小控件，底层是宿主全局注册的 kima 组件（KimaListItem / KimaButton / KimaSwitch / KimaCheckbox / KimaTextField / KimaTextarea / KimaSelect / KimaRadioGroup / KimaTabs / KimaDialog / KimaIcon）。
按字符串组件名渲染，运行时从宿主 app 解析——与扩展前端把 vue 外置同一架构，Bundle 不需要认识 kima。
kit(Icon) 用组件表里的 Icon 生成一次；设置页把它作为 ui 传给每个分类组件：
    <ui.List title="连接"><ui.Row title="API Key" description="…"><ui.Field type="password" v-model="key" /></ui.Row></ui.List>
    <ui.Card :icon="Globe02Icon" title="relay" subtitle="https://…" :tags="['chat', '3 个模型']" @click="open" />
    <ui.Button variant="primary" @click="add">添加</ui.Button>
    <ui.Search v-model="query" placeholder="搜索供应商" label="搜索供应商" />
    <ui.Checkbox v-model="flag" label="模拟工具" />
    <ui.Textarea :model-value="note" :rows="4" label="备注" @update:model-value="save" />
    <ui.Tabs v-model="tab" :items="[{ value: 'connect', label: '连接' }]"><template #panel="{ item }">…</template></ui.Tabs>
    <ui.Dialog :open="open" title="添加供应商" @update:open="open = $event">…</ui.Dialog>
外壳样式（分组卡片、行距、图标块、标签、空态、工具条）在 css 里，由 index.js 用 app.style 挂一次；控件的观感全部归 kima 的 style.css。
*/

import { defineComponent, h, ref, resolveDynamicComponent, watch } from 'vue'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'

/** @typedef {import('agent-extension').UiKit} UiKit */
/** @typedef {import('vue').Component} Component */

/** @type {UiKit | null} */
let made = null

// h() 的字符串参数一律当原生标签，不查注册表；全局注册的 kima 组件要用 resolveDynamicComponent 取。
// 在渲染函数里调它，currentRenderingInstance 挂着宿主 app 的上下文，能查到。取不到时它原样返回字符串，h() 退化为原生标签（形态还在，内容全无——不可用但不崩）。
/** @param {string} name */
const kima = name => /** @type {import('vue').Component} */ (resolveDynamicComponent(name))

/** @param {Component} Icon @returns {UiKit} */
export function kit(Icon) {
    if (made) return made
    // 图标一律走宿主的 Icon（唯一渲染器，线宽按尺寸算）：不再直接用 KimaIcon 的默认 2，
    // h() 里 kima('KimaIcon') 当组件用时拿不到宿主上下文，尺寸/线宽都不受控。
    /** @param {import('agent-extension').IconData} [icon] @param {string} [tone] */
    const tile = (icon, tone) => h('span', { class: ['ui-tile', `ui-tile--${tone || 'plain'}`], 'aria-hidden': 'true' }, [h(Icon, { icon, size: 20 })])
    const chevron = () => h('span', { class: 'ui-chevron' }, [h(Icon, { icon: ArrowRight01Icon, size: 16 })])

    const List = defineComponent({
        props: { title: String, note: String },
        setup: (props, { slots }) => () => h('section', { class: 'ui-list' }, [
            props.title && h('h3', { class: 'ui-list__title' }, props.title),
            h('div', { class: 'ui-list__card' }, slots.default?.()),
            props.note && h('p', { class: 'ui-list__note' }, props.note),
        ]),
    })

    // 一行设置：可带图标，link 时整行可点、末尾带箭头；默认插槽是右侧控件。
    // 结构用 KimaListItem（leading 放图标块、label/supporting 放标题和说明、trailing 放控件）：
    // 标题和说明走 kima 的原生槽，字号/行高/字重/省略全归库；行的 padding / 高度 / 列间距也归 kima。
    // wide 用在 textarea / json 这类宽行控件上：trailing 换到标题下方并占满整行。
    const Row = defineComponent({
        props: { title: String, description: String, icon: [Object, Array], tone: String, wide: Boolean, link: Boolean, on: Boolean },
        emits: ['click'],
        setup: (props, { slots, emit }) => () => h(kima('KimaListItem'), {
            class: ['ui-row', { 'ui-row--wide': props.wide, 'ui-row--link': props.link, 'is-on': props.on }],
            label: props.title,
            supporting: props.description,
            onClick: props.link ? () => emit('click') : undefined,
        }, {
            leading: () => props.icon ? [tile(props.icon, props.tone)] : [],
            default: () => slots.title?.() ?? [],
            trailing: () => [
                slots.default && h('span', { class: 'ui-row__control' }, slots.default()),
                props.link && chevron(),
            ],
        }),
    })

    // 列表里的一张卡片（供应商、MCP 连接）：图标、名字、一行副标题、几个小标签，点开进详情。
    const Card = defineComponent({
        props: { title: String, subtitle: String, icon: [Object, Array], tone: String, tags: { type: Array, default: () => [] }, off: Boolean },
        emits: ['click'],
        setup: (props, { slots, emit }) => () => h(kima('KimaListItem'), {
            class: ['ui-card', { 'is-off': props.off }],
            role: 'button',
            tabindex: 0,
            onClick: () => emit('click'),
            onKeydown: /** @param {KeyboardEvent} event */ event => event.key === 'Enter' && emit('click'),
        }, {
            leading: () => [props.icon ? tile(props.icon, props.tone || 'accent') : undefined],
            default: () => h('span', { class: 'ui-card__copy' }, [
                h('strong', props.title),
                props.subtitle && h('small', props.subtitle),
                props.tags.length ? h('span', { class: 'ui-tags' }, /** @type {string[]} */ (props.tags).filter(Boolean).map(tag => h('span', tag))) : undefined,
            ]),
            trailing: () => [
                slots.default && h('span', { class: 'ui-row__control', onClick: event => event.stopPropagation() }, slots.default()),
                chevron(),
            ],
        }),
    })

    // 按钮：KimaButton 的肤映射。variant：primary → filled（Grok 主按钮，文字色底）；
    // danger → tonal 换 css 里的危险色变量（kima 没有 danger 变体）；standard → 透明图标钮肤；默认 tonal（柔和底）。
    // 图标和文字可以混排在默认插槽里（kima 的 label 槽自带行内间距），leading / trailing 插槽照常透传；
    // title 等未声明的属性落到原生按钮上。
    const Button = defineComponent({
        props: { variant: String, type: { type: String, default: 'button' }, disabled: Boolean, loading: Boolean, label: String, iconOnly: Boolean },
        emits: ['click'],
        setup: (props, { slots, emit }) => () => h(kima('KimaButton'), {
            class: ['ui-button', { 'ui-button--danger': props.variant === 'danger' }],
            variant: props.variant === 'primary' ? 'filled' : props.variant === 'standard' ? 'standard' : 'tonal',
            type: props.type, disabled: props.disabled, loading: props.loading, label: props.label, iconOnly: props.iconOnly,
            onClick: /** @param {MouseEvent} event */ event => emit('click', event),
        }, { leading: slots.leading, default: slots.default, trailing: slots.trailing }),
    })

    const Switch = defineComponent({
        props: { modelValue: Boolean, label: String, disabled: Boolean },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => () => h(kima('KimaSwitch'), {
            modelValue: props.modelValue, disabled: props.disabled, 'aria-label': props.label,
            'onUpdate:modelValue': /** @param {boolean} value */ value => emit('update:modelValue', value),
        }),
    })

    // 勾选框：KimaCheckbox 直通；说明文字由组件自己渲染（就贴在方框右边，是它造型的一部分）。
    const Checkbox = defineComponent({
        props: { modelValue: Boolean, label: String, disabled: Boolean },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => () => h(kima('KimaCheckbox'), {
            modelValue: props.modelValue, label: props.label, disabled: props.disabled,
            'onUpdate:modelValue': /** @param {boolean} value */ value => emit('update:modelValue', value),
        }),
    })

    // 文本框：内部用 KimaTextField 缓冲每一次按键，失焦或回车（kima 的 change）才提交，避免每敲一个字就写一次配置。
    const Field = defineComponent({
        props: { modelValue: [String, Number], type: { type: String, default: 'text' }, placeholder: String, label: String },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => {
            /** @type {import('vue').Ref<string>} */
            const local = ref(String(props.modelValue ?? ''))
            watch(() => props.modelValue, value => { local.value = String(value ?? '') })
            const commit = () => {
                if (local.value === String(props.modelValue ?? '')) return
                const next = props.type === 'number' ? (local.value === '' ? undefined : Number(local.value)) : local.value
                emit('update:modelValue', next)
            }
            return () => h(kima('KimaTextField'), {
                modelValue: local.value, type: props.type, placeholder: props.placeholder, 'aria-label': props.label || props.placeholder,
                autocomplete: props.type === 'password' ? 'off' : undefined, spellcheck: false,
                'onUpdate:modelValue': /** @param {unknown} value */ value => { local.value = String(value ?? '') },
                'onChange': commit,
            })
        },
    })

    // 搜索框：即时过滤——每个按键都上抛（与 Field 的失焦提交相反），列表页配 computed 过滤。
    const Search = defineComponent({
        props: { modelValue: String, placeholder: String, label: String },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => () => h(kima('KimaTextField'), {
            modelValue: props.modelValue ?? '', type: 'search', placeholder: props.placeholder, 'aria-label': props.label || props.placeholder,
            'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
        }),
    })

    // 多行文本：与 Field 同一提交语义——内部缓冲按键，失焦（kima 的 change）才写回；高度随内容自动增长（kima 的 autoResize），rows 只是初始档。
    const Textarea = defineComponent({
        props: { modelValue: [String, Number], rows: { type: Number, default: 3 }, placeholder: String, label: String },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => {
            /** @type {import('vue').Ref<string>} */
            const local = ref(String(props.modelValue ?? ''))
            watch(() => props.modelValue, value => { local.value = String(value ?? '') })
            const commit = () => {
                if (local.value === String(props.modelValue ?? '')) return
                emit('update:modelValue', local.value)
            }
            return () => h(kima('KimaTextarea'), {
                modelValue: local.value, rows: props.rows, placeholder: props.placeholder, label: props.label,
                'onUpdate:modelValue': /** @param {unknown} value */ value => { local.value = String(value ?? '') },
                'onChange': commit,
            })
        },
    })

    const Select = defineComponent({
        props: { modelValue: String, options: { type: Array, default: () => [] }, label: String },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => () => h(kima('KimaSelect'), {
            modelValue: props.modelValue ?? '', items: props.options, label: props.label,
            'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
        }),
    })

    // 分段选择（允许 / 询问 / 拒绝）：横向单选组，每段都是 kima 的触达目标。
    const Segmented = defineComponent({
        props: { modelValue: String, options: { type: Array, default: () => [] }, label: String },
        emits: ['update:modelValue'],
        setup: (props, { emit }) => () => h(kima('KimaRadioGroup'), {
            modelValue: props.modelValue, options: props.options, label: props.label, orientation: 'horizontal',
            'onUpdate:modelValue': /** @param {string} value */ value => emit('update:modelValue', value),
        }),
    })

    const Empty = defineComponent({
        props: { icon: [Object, Array], title: String, text: String },
        // 空态图标和列表图标走同一个 KimaIcon（尺寸 / 颜色由 .ui-empty__icon 定），
        // 以前用 kit 的 Icon 包一层，32px 空心细描边在深底上几乎看不见。
        setup: (props, { slots }) => () => h('div', { class: 'ui-empty' }, [
            props.icon && h('span', { class: 'ui-empty__icon' }, [h(kima('KimaIcon'), { icon: props.icon, size: 32 })]),
            h('strong', props.title), props.text && h('p', props.text), slots.default?.(),
        ]),
    })

    // 标签页：KimaTabs 直通。items 是 { value, label }，插槽 #tab / #panel 原样交给 KimaTabs；
    // 供应商详情用它分「连接 / 模型」两页（旧前端 ProviderEditor 的 Tabs 结构）。
    const Tabs = defineComponent({
        props: { modelValue: [String, Number], items: { type: Array, default: () => [] } },
        emits: ['update:modelValue'],
        setup: (props, { slots, emit }) => () => h(kima('KimaTabs'), {
            modelValue: props.modelValue, items: props.items,
            'onUpdate:modelValue': /** @param {unknown} value */ value => emit('update:modelValue', value),
        }, slots),
    })

    // 弹层：KimaDialog 直通，open 受控。title / size / class 等属性落到原生 dialog（KimaDialog 从 attrs 里读标题）。
    // 旧前端的底部弹层（添加供应商、添加模型）在调用方用 class 改对齐，见 Providers.vue 的 .provider-sheet。
    const Dialog = defineComponent({
        props: { open: Boolean },
        emits: ['update:open'],
        setup: (props, { slots, emit }) => () => h(kima('KimaDialog'), {
            open: props.open,
            'onUpdate:open': /** @param {boolean} value */ value => emit('update:open', value),
        }, slots),
    })

    // KimaMorph 形变原语直通：Page 用它给「空白态 ↔ 分类页」补显隐与高度过渡，其他分类页也能拿去做行内展开。
    made = /** @type {UiKit} */ ({ Icon, List, Row, Card, Button, Switch, Checkbox, Field, Search, Textarea, Select, Segmented, Empty, Tabs, Dialog, Morph: kima('KimaMorph') })
    return made
}

export { css } from './ui.css.js'
