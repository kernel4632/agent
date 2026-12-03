/*
设置控件的外壳样式：kima 管控件大小和交互，设置页管表单行、分组和控件的排列。
变量用 web 的 Grok 变量（--bg / --soft / --text / --accent …），浅色深色自动跟随。
右侧容器窄于 560px 时，输入框、下拉和单选组移到标题下；开关留在右边。
*/
export const css = `
.ui-list { display: grid; gap: 8px; }
.ui-list + .ui-list { margin-top: 24px; }
.ui-list__title { margin: 0; padding: 0 6px; font-size: 13px; font-weight: 500; color: var(--faint); }
.ui-list__card { overflow: hidden; border-radius: 20px; background: var(--soft); }
.ui-list__note { margin: 2px 6px 0; font-size: 12.5px; line-height: 18px; color: var(--faint); }
.ui-row--link.is-on { background: var(--soft-strong); }
.ui-row { display: flex; align-items: center; gap: 8px 12px; min-height: 56px; padding: 8px 12px; }
.ui-row__copy { display: grid; flex: 1; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.ui-row__label { font-size: var(--kima-font-size-chrome); font-weight: var(--kima-font-weight-semi-bold); line-height: var(--kima-line-height-compact); }
.ui-row__description { color: var(--kima-color-on-surface-tertiary); font-size: var(--kima-font-size-hint); line-height: var(--kima-line-height-hint); }
.ui-row__control { display: flex; align-items: center; gap: 8px; min-width: 0; }
/* 同一列的输入框与下拉对齐；按钮和开关仍按自身宽度排列。 */
.ui-row__control:has(> .ui-control--fill) { flex: 0 1 44%; }
.ui-row__control > .ui-control--fill { width: 100%; min-width: 0; }
.ui-row--wide { flex-wrap: wrap; }
.ui-row--wide > .ui-row__control { flex: 0 0 100%; }
.ui-tile { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 12px; background: var(--soft-strong); color: var(--text); }
.ui-tile--accent { background: color-mix(in srgb, var(--accent) 14%, transparent); color: var(--accent); }
.ui-tile--success { background: color-mix(in srgb, var(--success) 14%, transparent); color: var(--success); }
.ui-tile--warn { background: color-mix(in srgb, var(--warn) 16%, transparent); color: var(--warn); }
.ui-chevron { display: grid; flex: none; color: var(--faint); }
/* 打开详情和改变连接开关是独立动作，两个控件同排。 */
.ui-card { display: flex; align-items: center; gap: 8px; border-radius: var(--kima-radius-panel); background: var(--soft); }
.ui-card--with-control { padding-inline-end: 8px; }
.ui-card__open { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; min-height: 56px; padding: 4px 12px; border: 0; border-radius: var(--kima-radius-md); background: transparent; color: var(--text); font: inherit; text-align: start; cursor: pointer; }
.ui-card__open:hover { background: var(--hover); }
.ui-card__open:active { background: var(--soft-strong); }
.ui-card__open:focus-visible { outline: var(--kima-focus-ring-width) solid var(--kima-color-focus-ring); outline-offset: var(--kima-focus-ring-offset); }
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
  .ui-row:has(.ui-control--fill, .ui-control--wrap) { flex-wrap: wrap; }
  .ui-row > .ui-row__control:has(.ui-control--fill, .ui-control--wrap) { flex: 0 0 100%; }
}
`
