/**
 * 检查器「属性」段：按类目分组的 trait 表（内容 / 无障碍 / 媒体 / 交互）+ 其他属性。
 *
 * 写回由宿主处理：`data-attr` 写 `node.attrs`、`data-field` 写节点字段，
 * 两者的差异（布尔属性用空串、URL 属性清空时保留）属于数据口径，不放视图里。
 */
import type { ElementNode } from '../../model/types';
import { attrFieldsFor, groupTraits, type AttrField } from '../../style/attrsSchema';
import { escapeAttr, escapeHtml } from '../../util/escape';
import type { Translate } from '../inspector';

export interface AttrsHost {
  t: Translate;
  node: ElementNode;
  /** 独立页签里默认展开（`<details open>`），嵌在元素页时保持折叠 */
  open?: boolean;
  /** 改一个 HTML 属性；`null` = 删除 */
  setAttr(key: string, value: string | boolean | null, keepInspector: boolean): void;
  /** 改一个节点字段（`prop: 'field'` 的 trait）；`null` = 删除 */
  setField(key: string, value: string | number | boolean | null): void;
  /** 新增自定义属性；校验与提示由宿主负责 */
  addAttr(key: string, value: string): void;
}

function attrRowHtml(host: AttrsHost, field: AttrField): string {
  const { t, node } = host;
  const isField = field.prop === 'field';
  const raw = isField ? (node as unknown as Record<string, unknown>)[field.key] : node.attrs[field.key];
  const value = raw === undefined || raw === null ? '' : String(raw);
  const bind = isField ? `data-field="${escapeAttr(field.key)}"` : `data-attr="${escapeAttr(field.key)}"`;
  if (field.type === 'boolean') {
    return `<label class="wp-attr-check"><input type="checkbox" ${bind} ${raw !== undefined ? 'checked' : ''}> <span>${escapeHtml(
      t(field.label)
    )}</span></label>`;
  }
  if (field.type === 'select') {
    return `<div class="wp-css-row"><label class="wp-css-label">${escapeHtml(t(field.label))}</label>
      <span class="wp-css-controls"><select class="wp-select wp-css-input" ${bind}>
        <option value="">${t('默认')}</option>
        ${(field.options ?? [])
          .map((option) => `<option value="${escapeAttr(option)}" ${value === option ? 'selected' : ''}>${escapeHtml(option)}</option>`)
          .join('')}
      </select></span></div>`;
  }
  const type = field.type === 'number' ? 'number' : 'text';
  return `<div class="wp-css-row"><label class="wp-css-label">${escapeHtml(t(field.label))}</label>
    <span class="wp-css-controls"><input class="wp-input wp-css-input" type="${type}" ${bind} value="${escapeAttr(
      value
    )}" placeholder="${escapeAttr(field.hint ?? '')}"></span></div>`;
}

export function attrsHtml(host: AttrsHost): string {
  const { t, node } = host;
  const fields = attrFieldsFor(node.tag);
  const known = new Set(fields.map((field) => (field.prop === 'field' ? `field:${field.key}` : field.key)));
  const extra = Object.keys(node.attrs).filter((key) => !known.has(key));
  const extraHtml = extra.length
    ? `<details class="wp-css-group"><summary>${t('section.otherProps')}<span class="wp-css-dot"></span></summary><div class="wp-css-body">${extra
        .map(
          (key) => `<div class="wp-css-row is-set"><label class="wp-css-label">${escapeHtml(key)}</label>
            <span class="wp-css-controls">
              <input class="wp-input wp-css-input" data-attr="${escapeAttr(key)}" value="${escapeAttr(node.attrs[key] ?? '')}">
              <button class="wp-css-reset" type="button" data-attr-reset="${escapeAttr(key)}" title="${escapeAttr(t('删除该属性'))}">↺</button>
            </span></div>`
        )
        .join('')}</div></details>`
    : '';

  const groups = groupTraits(fields)
    .map(
      (group) => `<div class="wp-attr-group"><div class="wp-attr-group-title">${escapeHtml(group.category)}</div>
        ${group.fields.map((field) => attrRowHtml(host, field)).join('')}</div>`
    )
    .join('');

  return `<details class="wp-section"${host.open ? ' open' : ''}><summary>${t('section.attrs')} · &lt;${escapeHtml(node.tag)}&gt;<span class="wp-chip">${
    Object.keys(node.attrs).length
  }</span></summary>
    <div class="wp-section-body wp-css-panel">
      ${groups}
      ${extraHtml}
      <div class="wp-attr-add">
        <input class="wp-input" id="wp-attr-key" placeholder="${escapeAttr(t('属性名，如 aria-label'))}" aria-label="${escapeAttr(t('属性名'))}">
        <input class="wp-input" id="wp-attr-value" placeholder="${escapeAttr(t('值'))}" aria-label="${escapeAttr(t('属性值'))}">
        <button class="wp-btn" type="button" id="wp-attr-add">${t('添加')}</button>
      </div>
    </div>
  </details>`;
}

/** 绑定：`data-attr` / `data-field` / `data-attr-reset` / 新增表单 */
export function bindAttrs(root: ParentNode, host: AttrsHost): void {
  for (const control of root.querySelectorAll<HTMLElement>('[data-attr]')) {
    const key = control.dataset.attr!;
    control.addEventListener('change', () => {
      if (control instanceof HTMLInputElement && control.type === 'checkbox') {
        host.setAttr(key, control.checked, true);
        return;
      }
      const value = (control as HTMLInputElement | HTMLSelectElement).value;
      host.setAttr(key, value, true);
    });
  }

  // 节点字段型 trait（`prop: 'field'`）：写节点字段而不是 HTML 属性
  for (const control of root.querySelectorAll<HTMLElement>('[data-field]')) {
    const key = control.dataset.field!;
    control.addEventListener('change', () => {
      const value =
        control instanceof HTMLInputElement && control.type === 'checkbox'
          ? control.checked
          : (control as HTMLInputElement | HTMLSelectElement).value;
      host.setField(key, value);
    });
  }

  for (const button of root.querySelectorAll<HTMLElement>('[data-attr-reset]')) {
    button.addEventListener('click', () => {
      host.setAttr(button.dataset.attrReset!, null, true);
    });
  }

  const add = root.querySelector<HTMLElement>('#wp-attr-add');
  if (add) {
    const keyInput = root.querySelector<HTMLInputElement>('#wp-attr-key');
    const valueInput = root.querySelector<HTMLInputElement>('#wp-attr-value');
    add.addEventListener('click', () => {
      if (!keyInput || !valueInput) return;
      host.addAttr(keyInput.value.trim().toLowerCase(), valueInput.value.trim());
    });
  }
}