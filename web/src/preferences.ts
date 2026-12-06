/*
界面偏好：config.appearance 是唯一来源，存在 ~/.agent/config.json，跟着配置导出一起带走。

数据流：
  1. main.ts 启动时 installPreferences() 先按系统色设一次 data-appearance-scheme，再用
     API.op('settings.get') 取一次配置；
  2. preferences.ts 包住 API.op：settings.set / settings.save / data.import 返回的新配置
     会立刻重放到根节点，设置页保存后界面同步变化，不用刷新；
  3. apply() 把 appearance 映射成 <html data-appearance-*> 属性、主题色和强调色变量；
  4. App.vue 的样式按这些属性切换深浅色、圆角、密度、动效和焦点轮廓，Process / ToolCall
     读 preferences.autoExpandTools 决定工具过程的初始展开。

调用示例：
    await installPreferences()
    apply({ appearance: { theme: 'dark', radius: 'round' } })
*/
import { reactive } from 'vue'
import { API } from './api'

/** config.appearance 里界面认识的字段。 */
export interface Appearance {
  theme?: string
  accent?: string
  radius?: string
  density?: string
  motion?: string
  focusRing?: boolean
  autoExpandTools?: boolean
}

/** 组件读的偏好镜像：Process / ToolCall 用它决定工具过程初始是否展开。 */
export const preferences = reactive({ autoExpandTools: true })

// 保存的偏好只认这几档；写坏了按默认值处理，不让界面落到没有变量的状态。
const THEMES = ['system', 'light', 'dark']
const RADII = ['compact', 'default', 'round']
const DENSITIES = ['compact', 'default', 'comfortable']
const MOTIONS = ['full', 'reduced']

// 从配置里挑一个合法档位；写坏了用默认值
const pick = (value: unknown, allowed: string[], fallback: string) =>
  typeof value === 'string' && allowed.includes(value) ? value : fallback

const dark = matchMedia('(prefers-color-scheme: dark)')

function accent(value: unknown) {
  const root = document.documentElement
  const text = typeof value === 'string' ? value.trim() : ''
  // 颜色值直接进 CSS 变量，先让浏览器确认它是合法颜色；不合法就回落到内置蓝。
  if (!text || !CSS.supports('color', text)) {
    // 不是合法颜色：把强调色相关的变量全部清掉，回落到内置蓝
    const accentVars = [
      '--accent', '--accent-hover',
      '--kima-color-accent', '--kima-color-accent-hover', '--kima-color-accent-active',
    ]
    for (const name of accentVars) root.style.removeProperty(name)
    return
  }
  root.style.setProperty('--accent', text)
  root.style.setProperty('--accent-hover', `color-mix(in srgb, ${text} 82%, white)`)
  // kima 控件用 --kima-color-accent 画选中态和焦点环，一起换成用户挑的颜色。
  root.style.setProperty('--kima-color-accent', text)
  root.style.setProperty('--kima-color-accent-hover', `color-mix(in srgb, ${text} 82%, white)`)
  root.style.setProperty('--kima-color-accent-active', `color-mix(in srgb, ${text} 82%, black)`)
}

// 记住最近一次 appearance，系统配色切换时要按它重算主题。
let current: Appearance = {}

/** 把一份配置里的 appearance 应用到根节点。 */
export function apply(config: Record<string, unknown> | undefined) {
  const root = document.documentElement
  const appearance = (config?.appearance && typeof config.appearance === 'object' ? config.appearance : {}) as Appearance
  const theme = pick(appearance.theme, THEMES, 'system')
  current = { ...appearance, theme }
  // 主题只有 system 需要看系统；其余两档直接把最终配色写进属性，App.vue 按它切变量。
  root.dataset.appearanceScheme = theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme
  root.dataset.appearanceRadius = pick(appearance.radius, RADII, 'default')
  root.dataset.appearanceDensity = pick(appearance.density, DENSITIES, 'default')
  root.dataset.appearanceMotion = pick(appearance.motion, MOTIONS, 'full')
  root.dataset.appearanceFocus = appearance.focusRing ? 'strong' : 'off'
  accent(appearance.accent)
  // 旧版默认值是「自动展开」；没有这个字段时保持现在的行为。
  preferences.autoExpandTools = appearance.autoExpandTools !== false
}

  // 第一帧就按系统配色来，避免深色系统先闪一下浅色；后端读回配置后再精确覆盖。
  document.documentElement.dataset.appearanceScheme = dark.matches ? 'dark' : 'light'
  dark.addEventListener('change', () => {
    // 跟随系统或还没读过配置：系统切换时重算主题
    if (!current.theme || current.theme === 'system') apply({ appearance: current })
  })

/** 启动时读一次配置，并让后续保存配置的 op 都把新值送到根节点。后端没起来时安静地用默认值。 */
export async function installPreferences() {
  const op = API.op
  API.op = async (name: string, body?: unknown) => {
    const result = await op(name, body)
    // 这三类 op 的返回值就是整份新配置；data.export 只读，不重放。
    const isSave = name === 'settings.set' || name === 'settings.save' || name === 'data.import'
    if (isSave) apply(result as Record<string, unknown>)
    return result
  }
  await API.op('settings.get')
    .then(config => apply(config as Record<string, unknown>))
    .catch(() => {})
}
