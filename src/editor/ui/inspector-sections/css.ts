/**
 * 检查器「CSS」段：样式字段分组面板 + 自定义属性行 + 添加属性。
 *
 * 这一段原先在 `app.ts` 里，卡住不下沉的原因是样式控件注册表直接吃 `EditorApp`
 * （`control.render({ editor: this, ... })`）。现在改用窄端口：视图只管排版和事件，
 * 控件本体与交互由宿主 `controlBody()` / `controlBind()` 向注册表要，`ui/` 不 import `app.ts`。
 *
 * 边界：视图决定"什么时候调 commit / preview"，值是内联还是来自样式规则由宿主 `valueOf()` 决定。
 */
import type { ElementNode } from '../../model/types';
import { CSS_FIELDS, CSS_GROUPS, cssField, isCssFieldVisible, isKnownCssProp, isValidCssValue, type CssConditionContext, type CssField } from '../../style/cssProps';
import { escapeAttr, escapeHtml } from '../../util/escape';
import type { Translate } from '../inspector';

/** 与 `app.ts` 的 `CommitOptions` 结构一致；这里不 import，避免 `ui/` 反向依赖 */
export interface CssCommitOptions {
  mergeKey?: string;
  mergeWindowMs?: number;
  silent?: boolean;
}

/** 控件拿到的一组回调：由视图包好（带行内 `is-set` 标记），宿主只负责转交 */
export interface CssRowHooks {
  commit(value: string | null, options?: CssCommitOptions): void;
  preview(value: string | null): void;
  rerender(): void;
}

export interface CssControlAsk {
  /** 本级取值（未设置为空串） */
  value: string;
  set: boolean;
  /** 继承 / 默认值的展示文案 */
  placeholder: string;
  hooks: CssRowHooks;
}

export interface CssHost {
  t: Translate;
  node: ElementNode;
  /** 该属性的本级取值：先查样式规则，再退回老工程的内联声明 */
  valueOf(prop: string): string;
  /** 画布上的计算值，用于"继承自父级"提示 */
  computedOf(prop: string): string;
  /** 父元素画布计算值：flex/grid 子项属性按父级 display 显隐 */
  parentComputedOf?(prop: string): string;
  /** 控件本体 HTML + 控件 id（外层 label 与重置按钮由这里出） */
  controlBody(field: CssField, ask: CssControlAsk): { id: string; html: string };
  /** 控件接管整行交互时返回 true；返回 false 表示走通用 `data-css` 绑定 */
  controlBind(row: HTMLElement, field: CssField, ask: CssControlAsk): boolean;
  commit(prop: string, value: string | null, options?: CssCommitOptions): void;
  preview(prop: string, value: string | null): void;
  rerender(): void;
  toast(message: string): void;
}

function visibilityContext(host: CssHost): CssConditionContext {
  return {
    valueOf: (prop) => host.valueOf(prop),
    computedOf: (prop) => host.computedOf(prop),
    parentComputedOf: (prop) => host.parentComputedOf?.(prop) ?? '',
    tag: host.node.tag
  };
}

/** 一行样式的占位文案：给了 hint 用 hint，可继承属性没设值时显示计算值 */
function placeholderOf(host: CssHost, field: CssField): string {
  if (field.inherited && host.valueOf(field.prop).trim() === '') {
    const inherited = host.computedOf(field.prop);
    if (inherited) return `继承 ${inherited}`;
  }
  return field.hint ?? '';
}

export function cssRowHtml(host: CssHost, field: CssField, hooks: CssRowHooks): string {
  const { t } = host;
  const raw = host.valueOf(field.prop);
  const set = raw.trim() !== '';
  const visible = isCssFieldVisible(field, visibilityContext(host));
  const control = host.controlBody(field, { value: raw, set, placeholder: placeholderOf(host, field), hooks });
  return `<div class="wp-css-row ${set ? 'is-set' : ''}" data-css-prop="${escapeAttr(field.prop)}" data-css-control="${escapeAttr(
    control.id
  )}" ${visible ? '' : 'hidden'}>
      <label class="wp-css-label" title="${escapeAttr(field.prop)}">${escapeHtml(t(field.label))}${
        field.inherited ? `<span class="wp-css-inherit" title="${escapeAttr(t('CSS 可继承属性'))}">↧</span>` : ''
      }</label>
      <span class="wp-css-controls">${control.html}
        <button class="wp-css-reset" type="button" data-css-reset="${field.prop}" title="${escapeAttr(t('清空（回到继承/默认）'))}" ${
          set ? '' : 'hidden'
        }>↺</button>
      </span>
    </div>`;
}

export function cssPanelHtml(host: CssHost, declaredProps: string[]): string {
  const { t } = host;
  const custom = declaredProps.filter((prop) => !cssField(prop));
  const setCount = declaredProps.length;
  const noopHooks: CssRowHooks = { commit: () => undefined, preview: () => undefined, rerender: () => undefined };
  const groups = CSS_GROUPS.map((group, index) => {
    const fields = CSS_FIELDS.filter((field) => field.group === group.id);
    const visibleFields = fields.filter((field) => isCssFieldVisible(field, visibilityContext(host)));
    const hasValue = visibleFields.some((field) => host.valueOf(field.prop).trim() !== '');
    return `<details class="wp-css-group" ${hasValue || (index === 0 && setCount === 0) ? 'open' : ''}>
        <summary>${t(group.label)}${hasValue ? `<span class="wp-css-dot" title="${escapeAttr(t('本组有设置'))}"></span>` : ''}</summary>
        <div class="wp-css-body">${fields.map((field) => cssRowHtml(host, field, noopHooks)).join('')}</div>
      </details>`;
  }).join('');

  const customHtml = custom.length
    ? `<details class="wp-css-group" open><summary>${t('section.customProps')}<span class="wp-css-dot"></span></summary>
          <div class="wp-css-body">${custom
            .map(
              (prop) => `<div class="wp-css-row is-set">
                <label class="wp-css-label">${escapeHtml(prop)}</label>
                <span class="wp-css-controls">
                  <input class="wp-input wp-css-input" data-css="${escapeAttr(prop)}" value="${escapeAttr(host.valueOf(prop))}">
                  <button class="wp-css-reset" type="button" data-css-reset="${escapeAttr(prop)}" title="${escapeAttr(t('删除该属性'))}">↺</button>
                </span>
              </div>`
            )
            .join('')}</div></details>`
    : '';

  return `<details class="wp-section" open><summary>${t('section.css')}<span class="wp-chip">${t('section.cssCount', { count: setCount })}</span></summary>
      <div class="wp-section-body wp-css-panel">
        ${customHtml}
        ${groups}
        <div class="wp-attr-add">
          <input class="wp-input" id="wp-css-prop" placeholder="${escapeAttr(t('属性名，如 grid-template-columns'))}" aria-label="${escapeAttr(t('CSS 属性名'))}">
          <input class="wp-input" id="wp-css-value" placeholder="${escapeAttr(t('值，如 repeat(3, 1fr)'))}" aria-label="${escapeAttr(t('CSS 值'))}">
          <button class="wp-btn" type="button" id="wp-css-add">${t('添加')}</button>
        </div>
        <span class="wp-empty-hint">${t('取值就是 CSS 原生写法；清空即回到继承或默认。全部写进覆盖类，导出与画布同一份。')}</span>
      </div>
    </details>`;
}

/** 依赖属性变化后原地同步显隐，不重绘面板，保住焦点与滚动位置 */
function syncCssVisibility(container: HTMLElement, host: CssHost): void {
  for (const row of container.querySelectorAll<HTMLElement>('.wp-css-row[data-css-prop]')) {
    const field = cssField(row.dataset.cssProp!);
    if (!field) continue;
    row.hidden = !isCssFieldVisible(field, visibilityContext(host));
  }
}

/** 面板渲染后绑定交互：自定义控件优先接管，其余走通用 `data-css` 三件套 */
export function bindCssPanel(container: HTMLElement, host: CssHost): void {
  const markRow = (control: HTMLElement, set: boolean): void => {
    const row = control.closest<HTMLElement>('.wp-css-row');
    row?.classList.toggle('is-set', set);
    const reset = row?.querySelector<HTMLElement>('[data-css-reset]');
    if (reset) reset.hidden = !set;
  };

  const hooksFor = (row: HTMLElement, prop: string): CssRowHooks => ({
    commit: (value, options) => {
      host.commit(prop, value, options);
      markRow(row, value !== null && String(value).trim() !== '');
      syncCssVisibility(container, host);
    },
    preview: (value) => {
      host.preview(prop, value);
      markRow(row, value !== null && String(value).trim() !== '');
      syncCssVisibility(container, host);
    },
    rerender: () => host.rerender()
  });

  // 1) 自定义控件：给了 bind 就完全接管这一行（面板不认识它的内部结构）
  for (const row of container.querySelectorAll<HTMLElement>('.wp-css-row[data-css-prop]')) {
    const prop = row.dataset.cssProp!;
    const field: CssField = cssField(prop) ?? { prop, label: prop, group: 'layout', type: 'text' };
    const value = host.valueOf(prop);
    const bound = host.controlBind(row, field, {
      value,
      set: value.trim() !== '',
      placeholder: placeholderOf(host, field),
      hooks: hooksFor(row, prop)
    });
    if (bound) row.dataset.cssBound = '1';
  }

  // 2) 通用文本 / 数字 / 下拉 / 颜色：输入即预览，change 即提交（同属性连续输入合成一步撤销）
  for (const control of container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-css]')) {
    if (control.closest<HTMLElement>('.wp-css-row')?.dataset.cssBound === '1') continue;
    const prop = control.dataset.css!;
    const apply = (commit: boolean): boolean => {
      const value = control.value.trim();
      if (value !== '' && !isValidCssValue(prop, value)) {
        control.classList.add('is-invalid');
        if (commit) host.toast(host.t('「{value}」不是 {prop} 的合法取值', { value, prop }));
        return false;
      }
      control.classList.remove('is-invalid');
      markRow(control, value !== '');
      const next = value === '' ? null : value;
      if (commit) host.commit(prop, next);
      else host.preview(prop, next);
      syncCssVisibility(container, host);
      return true;
    };
    control.addEventListener('input', () => apply(false));
    control.addEventListener('change', () => {
      apply(true);
    });
  }

  for (const picker of container.querySelectorAll<HTMLInputElement>('[data-css-pick]')) {
    if (picker.closest<HTMLElement>('.wp-css-row')?.dataset.cssBound === '1') continue;
    const prop = picker.dataset.cssPick!;
    picker.addEventListener('input', () => {
      host.commit(prop, picker.value);
    });
  }

  for (const button of container.querySelectorAll<HTMLElement>('[data-css-reset]')) {
    button.addEventListener('click', () => {
      host.commit(button.dataset.cssReset!, null);
      host.rerender();
    });
  }

  const cssAdd = container.querySelector<HTMLElement>('#wp-css-add');
  if (cssAdd) {
    const propInput = container.querySelector<HTMLInputElement>('#wp-css-prop')!;
    const valueInput = container.querySelector<HTMLInputElement>('#wp-css-value')!;
    cssAdd.addEventListener('click', () => {
      const prop = propInput.value.trim().toLowerCase();
      const value = valueInput.value.trim();
      if (!prop) {
        host.toast('先填属性名');
        return;
      }
      if (!isKnownCssProp(prop)) {
        host.toast('该属性不在白名单：可用 schema 内属性或 --自定义属性');
        return;
      }
      if (!isValidCssValue(prop, value)) {
        host.toast(host.t('「{value}」不是合法 CSS 值', { value }));
        return;
      }
      host.commit(prop, value);
      host.rerender();
    });
  }
}