/*
设置控件的外壳样式：控件与行的几何（按钮 40px、字段 57px、开关、行的 padding / 行高 / 列间距）全部归 kima 的 style.css，
这里只留真正管布局的壳：分组卡片、图标块、标签、行内控件组的排列、空态、工具条、提示行和错误行。
变量用 web 的 Grok 变量（--bg / --soft / --text / --accent …），浅色深色自动跟随。
行壳 .ui-row 挂在 KimaListItem 根上（也被分类页用在自家裸元素上，如 Provider.vue 的编辑行）；
kima 的行规则带 scoped 属性选择器（特异性 0,2,0），所以这里不再覆写行的 padding / 行高 / 列间距——写了也压不过，只会误导读的人。
pane 容器窄于 560px（手机）时，输入框、下拉和单选组换到标题下面并占满整行；开关和箭头留在右边。
*/
export const css = `
.ui-list { display: grid; gap: 8px; }
.ui-list + .ui-list { margin-top: 24px; }
.ui-list__title { margin: 0; padding: 0 6px; font-size: 13px; font-weight: 500; color: var(--faint); }
.ui-list__card { overflow: hidden; border-radius: 20px; background: var(--soft); }
.ui-list__note { margin: 2px 6px 0; font-size: 12.5px; line-height: 18px; color: var(--faint); }
.ui-row--link { cursor: pointer; }
/* KimaListItem 给所有行都挂了手型光标和悬停亮层；非链接行不可点，把真状态还给用户。 */
.ui-row:not(.ui-row--link) { cursor: default; }
.ui-row:not(.ui-row--link)::after { content: none; }
.ui-row.is-on { background: var(--soft-strong); }
.ui-row--wide { flex-wrap: wrap; }
/* 宽行（textarea / json）：控件组换到标题下面占满整行，与手机态同一处理（flex-basis 铺开 trailing）。 */
.ui-row--wide .kima-list-item__trailing { flex-basis: 100%; }
.ui-row--wide .ui-row__control { width: 100%; justify-content: flex-start; }
/* 行右侧控件组：横向排列、贴行右缘。kima 的 trailing 槽是 flex:none 自适应宽，
 * 所以这里给个可计算的定宽上下限——width:100% 在 auto 宽的 flex 父级里解析不出（实测只等于内容宽）。 */
.ui-row__control { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex: none; max-width: 100%; }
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
.ui-empty strong { color: var(--text); font-size: 16px; font-weight: 500; }
.ui-empty p { margin: 0; font-size: 13px; }
.ui-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
.ui-hint { margin: 0 0 16px; padding: 0 6px; font-size: 13px; line-height: 20px; color: var(--muted); }
.ui-error { margin: 0 0 12px; padding: 10px 14px; border-radius: 12px; background: color-mix(in srgb, var(--danger) 10%, transparent); color: var(--danger); font-size: 13px; }
@container pane (max-width: 560px) {
  .ui-row:has(.kima-text-field, .kima-select, .kima-radio-group) { flex-wrap: wrap; }
  /* 换行后 trailing 槽占满整行：kima trailing 是 flex:none，basis 100% 才能真的铺开。 */
  .ui-row:has(.kima-text-field, .kima-select, .kima-radio-group) .kima-list-item__trailing { flex-basis: 100%; }
  .ui-row:has(.kima-text-field, .kima-select, .kima-radio-group) .ui-row__control { width: 100%; justify-content: flex-start; }
}
`
