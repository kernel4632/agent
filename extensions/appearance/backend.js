/*
外观：把界面偏好登记成设置页的一张表，字段全部落在 config.appearance.*。
宿主前端（web/src/preferences.ts）在启动和每次保存后读这份配置，映射成 <html> 上的属性与 CSS 变量；
这里只负责描述字段和补默认值，不参与渲染。
默认值在 Store.config() 读出时补齐：设置页的下拉一开始就显示「跟随系统 / 标准」，
导出的配置也带着这些值，换机器后行为一致。没有写这些字段的旧配置读出来一样能用。
调用示例：
    ctx.use('settings').add({ id: 'appearance', title: '外观', fields: [...] })
*/

// 只认这几档，写坏了按默认值处理（与 web/src/preferences.ts 的允许值一致）。
const THEMES = ['system', 'light', 'dark']
const RADII = ['compact', 'default', 'round']
const DENSITIES = ['compact', 'default', 'comfortable']
const MOTIONS = ['full', 'reduced']

/** @param {unknown} value @param {string[]} allowed @param {string} fallback */
const pick = (value, allowed, fallback) => typeof value === 'string' && allowed.includes(value) ? value : fallback

/** @param {Record<string, any>} config */
function normalize(config) {
    const raw = config.appearance && typeof config.appearance === 'object' ? config.appearance : {}
    return {
        ...config,
        appearance: {
            ...raw,
            theme: pick(raw.theme, THEMES, 'system'),
            radius: pick(raw.radius, RADII, 'default'),
            density: pick(raw.density, DENSITIES, 'default'),
            motion: pick(raw.motion, MOTIONS, 'full'),
            focusRing: raw.focusRing === true,
            accent: typeof raw.accent === 'string' ? raw.accent : '',
        },
    }
}

/** @param {import('agent-backend').Ctx} ctx */
export default ctx => {
    const settings = /** @type {{ add(form: { id: string, title: string, fields: any }): void } | undefined} */ (ctx.use('settings'))
    settings?.add({
        id: 'appearance',
        title: '外观',
        fields: [
            {
                key: 'appearance.theme', type: 'select', label: '界面主题', description: '工作区用浅色、深色，还是跟着系统走',
                options: [{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }],
            },
            {
                key: 'appearance.accent', type: 'text', label: '强调色', description: '按钮、选中态和键盘焦点使用的颜色，写 CSS 颜色值，例如 #1084fe',
            },
            {
                key: 'appearance.radius', type: 'select', label: '圆角', description: '面板、卡片和控件的圆角大小',
                options: [{ value: 'compact', label: '方正' }, { value: 'default', label: '标准' }, { value: 'round', label: '圆润' }],
            },
            {
                key: 'appearance.density', type: 'select', label: '密度', description: '消息之间和界面元素之间的留白',
                options: [{ value: 'compact', label: '紧凑' }, { value: 'default', label: '标准' }, { value: 'comfortable', label: '宽松' }],
            },
            {
                key: 'appearance.motion', type: 'select', label: '动效', description: '过渡动画的节奏；系统要求减少动画时仍然以系统为准',
                options: [{ value: 'full', label: '完整' }, { value: 'reduced', label: '减少' }],
            },
            {
                key: 'appearance.focusRing', type: 'boolean', label: '增强键盘焦点', description: '让 Tab 键切换时焦点轮廓更明显',
            },
        ],
    })

    // 读出配置时补默认值：设置页的下拉和开关一开始就是真实值，不是「请选择」。
    ctx.patch(ctx.Store, 'config', /** @param {() => Promise<Record<string, any>>} original */ original => async () => normalize(await original()))
}
