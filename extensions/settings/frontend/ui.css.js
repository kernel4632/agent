/*
设置控件的外壳样式：控件外观（按钮 40px、字段 44px、开关、涟漪）归 kima 的 style.css，
这里管布局：分组卡片、行的几何（行高 / 内边距 / 列间距）、图标块、标签、行内控件的宽度与排列、空态、工具条、提示行和错误行。
变量用 web 的 Grok 变量（--bg / --soft / --text / --accent …），浅色深色自动跟随。
行壳 .ui-row 挂在 KimaListItem 根上（也被分类页用在自家裸元素上，如 Provider.vue 的编辑行）；
kima 的行规则带 scoped 属性选择器（特异性 0,2,0），要压过它就得写三连类名 .ui-row.kima-list-item——
行高和内边距只在下面这一处定，分类页不再各自写一份。
右侧控件的宽度也在这里定：下拉和文本框 240px，数字框 120px 右对齐；各页有特殊需要的宽控件（供应商地址 300px、
权限工具名 200px）用类名排除在外。
窄于 560px（手机）时，输入框、下拉和单选组换到标题下面并占满整行；开关和箭头留在右边。
*/
export const css = `
.ui-list { display: grid; gap: 8px; }
.ui-list + .ui-list { margin-top: 24px; }
/* 分组标题的内边距和首页 .set__group-label 一样是 8px，两处标题才会落在同一条竖线上。 */
.ui-list__title { margin: 0; padding: 0 8px; font-size: 13px; font-weight: 500; line-height: 18px; color: var(--faint); }
.ui-list__card { overflow: hidden; border-radius: var(--card-radius, 20px); background: var(--soft); }
.ui-list__note { margin: 2px 8px 0; font-size: 12.5px; line-height: 18px; color: var(--faint); }
.ui-row--link { cursor: pointer; }
/* KimaListItem 给所有行都挂了手型光标和悬停亮层；非链接行不可点，把真状态还给用户。 */
.ui-row:not(.ui-row--link) { cursor: default; }
.ui-row:not(.ui-row--link)::after { content: none; }
.ui-row.is-on { background: var(--soft-strong); }
/* 行的几何：min-height 72px、内边距 4/20、列间距 12，一律压过 kima 自带的两行规则。
 * 横向 20px 与首页卡片、技能页、扩展页对齐；纵向 4px 是 kima 的写法，配合下面 trailing 的
 * flex-start 让控件中心正好落在标题中心（4 + 44/2 = 26 = (72-40)/2 + 10）。 */
.ui-row.kima-list-item { min-height: 72px; padding: 4px 20px; column-gap: 12px; }
.ui-row--wide { flex-wrap: wrap; }
/* 宽行（textarea / json）：控件组换到标题下面占满整行，与手机态同一处理（flex-basis 铺开 trailing）。 */
.ui-row--wide .kima-list-item__trailing { flex-basis: 100%; }
.ui-row--wide .ui-row__control { width: 100%; justify-content: flex-start; }
/* 宽行里的控件是 flex 子项，width:auto 会被内容宽度（textarea 的默认列宽）定住，这里让它吃满整行。
 * 按钮不算：按钮被 flex 拉满就从胶囊变成一整条灰带（数据管理页的「选择配置文件」实测 784px 宽）。 */
.ui-row--wide .ui-row__control > :not(.kima-button) { min-width: 0; flex: 1 1 auto; }
/* 行右侧控件组：横向排列、贴行右缘。kima 的 trailing 槽是 flex:none 自适应宽，
 * 所以这里给个可计算的定宽上下限——width:100% 在 auto 宽的 flex 父级里解析不出（实测只等于内容宽）。 */
.ui-row__control { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: none; max-width: 100%; }
/* 有说明的两行行：文字组是「标题 20 + 4 + 说明 16」，标题中心比行中心高 10px；
 * 下拉和文本框若跟着行居中，里边的字会比标题低 10px（实测 232 对 222），看着没对齐。
 * 把这段文字的控件顶到行顶（行内边距 4 + 控件 44 的一半 = 26，正好是标题中心），开关和按钮仍居中。 */
.ui-row:not(.ui-row--wide):has(.kima-select, .kima-text-field, .kima-radio-group) .kima-list-item__trailing {
  align-self: flex-start;
}
/* 行内控件的宽度规则：下拉和文本框统一 240px，数字框只放数字、窄一档 120px 并右对齐；
 * 供应商 / MCP / 权限页自己声明了 300px、200px 的宽控件（地址、密钥、工具名），用 :not 让它们照旧。 */
.ui-row__control > .kima-select:not(.provider-control, .mcp__control),
.ui-row__control > .kima-text-field:not(.provider-control, .mcp__control, .rules__field) { width: 240px; max-width: 100%; }
.ui-row__control > .kima-text-field:has(input[type='number']) { width: 120px; }
.ui-row__control input[type='number'] { text-align: right; font-variant-numeric: tabular-nums; }
.ui-tile { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 12px; background: var(--soft-strong); color: var(--text); }
.ui-tile--accent { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
.ui-tile--success { background: color-mix(in srgb, var(--success) 14%, transparent); color: var(--success); }
.ui-tile--warn { background: color-mix(in srgb, var(--warn) 16%, transparent); color: var(--warn); }
.ui-chevron { display: grid; flex: none; color: var(--faint); }
/* 列表卡片（供应商、MCP 连接）：几何归 kima 列表项，这里只管文字排版与标签。 */
.ui-card { color: var(--text); cursor: pointer; }
.ui-card + .ui-card { margin-top: 8px; }
.ui-card.is-off .ui-tile { background: var(--soft-strong); color: var(--faint); }
.ui-card__copy { display: grid; gap: 3px; flex: 1; min-width: 0; }
.ui-card__copy strong { font-size: 15px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-card__copy small { font-size: 12.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.ui-tags > span { padding: 1px 8px; border-radius: 999px; background: var(--soft-strong); color: var(--muted); font-size: 11.5px; line-height: 18px; }
/* danger 按钮肤：kima 的按钮没有 danger 变体，kit 的 Button 在 variant="danger" 时挂 .ui-button--danger，
 * 在按钮元素上把 tonal 肤消费的几个颜色变量换成 kima 自己的危险梯子（底 14% / hover 18% / active 24%）；
 * 悬停、按下、涟漪、禁用这些交互表现仍是 kima 的。 */
.ui-button--danger {
  --kima-color-primary: var(--kima-color-error);
  --kima-color-primary-soft: var(--kima-color-error-secondary);
  --kima-color-wash-active: var(--kima-color-error-secondary-hover);
  --kima-color-wash-selected: var(--kima-color-error-secondary-active);
}
.ui-empty { display: grid; justify-items: center; gap: 10px; padding: 48px 20px; color: var(--faint); text-align: center; }
/* 空态图标：40px 的格子里放 32px 图标，用 muted 而不是 faint——深底上 faint 的空心描边几乎看不见；
 * 图标本身的线宽由图标那一路统一。 */
.ui-empty__icon { display: grid; width: 40px; height: 40px; place-items: center; color: var(--muted); }
.ui-empty strong { color: var(--text); font-size: 16px; font-weight: 500; }
.ui-empty p { margin: 0; font-size: 13px; }
.ui-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 12px; margin-bottom: 16px; }
/* 工具条里的搜索框可以独占一行（配合 wrap），计数这类小字换到下一行，不再和搜索框挤着对基线。 */
.ui-toolbar > .kima-text-field { flex: 1 1 260px; min-width: 0; }
.ui-hint { margin: 0 0 16px; padding: 0 8px; font-size: 13px; line-height: 20px; color: var(--muted); }
.ui-error { margin: 0 0 12px; padding: 10px 14px; border-radius: 12px; background: color-mix(in srgb, var(--danger) 10%, transparent); color: var(--danger); font-size: 13px; }
@container set (max-width: 560px) {
  .ui-row:has(.kima-text-field, .kima-select, .kima-radio-group) { flex-wrap: wrap; }
  /* 换行后 trailing 槽占满整行：kima trailing 是 flex:none，basis 100% 才能真的铺开。 */
  .ui-row:has(.kima-text-field, .kima-select, .kima-radio-group) .kima-list-item__trailing { flex-basis: 100%; align-self: auto; }
  .ui-row:has(.kima-text-field, .kima-select, .kima-radio-group) .ui-row__control { width: 100%; justify-content: flex-start; }
  /* 窄屏换行后控件铺满整行，240 / 120 的定宽让位。 */
  .ui-row__control > .kima-select:not(.provider-control, .mcp__control),
  .ui-row__control > .kima-text-field:not(.provider-control, .mcp__control, .rules__field) { width: 100%; }
}
`
