/**
 * 属性控件注册表（对应 GrapesJS `StyleManager.addType`）。
 *
 * 为什么要这层：属性面板过去写死了 text / number / color / select 四个分支，
 * 插件想加"四向间距联动""阴影预设""渐变""单位切换"就必须改核心源码。
 * 现在控件是数据：`registerStyleControl('spacing', { render, bind })`，
 * 字段里把 `type` 写成 `'spacing'` 就能用上，核心面板一行都不用动。
 *
 * 约定：
 * - `render` 只产出控件本体（外层 label / 重置按钮由面板负责）；
 * - 不给 `bind` 时，面板会按"控件带 `data-css="<prop>"`"的通用方式绑定（输入即预览、失焦即提交）；
 * - 给了 `bind` 就完全接管该行交互，可以自己调用 `ctx.commit()` / `ctx.preview()`。
 */
import { escapeAttr, escapeHtml, hexColorOf } from '../util/escape';
import { cssField, type CssField } from './cssProps';

export interface StyleControlContext<E> {
  editor: E;
  field: CssField;
  nodeId: string;
  /** 当前本级取值（未设置为空串） */
  value: string;
  /** 本级是否有值（false = 显示继承/默认） */
  set: boolean;
  /** 继承值的展示文案（`继承 16px`），无则空 */
  placeholder: string;
  /** 提交（可撤销），`null` = 清空属性 */
  commit(value: string | null, options?: { mergeKey?: string; silent?: boolean }): void;
  /** 只改内存与画布，不记撤销 */
  preview(value: string | null): void;
  /** 重绘检查器（复合控件改完结构后调用） */
  rerender(): void;
}

export interface StyleControl<E> {
  /** 与 `CssField.type` 对应 */
  id: string;
  label?: string;
  /** 控件本体 HTML */
  render(ctx: StyleControlContext<E>): string;
  /** 可选：接管交互；不给则走通用 `data-css` 绑定 */
  bind?(row: HTMLElement, ctx: StyleControlContext<E>): void;
}

export class StyleControlRegistry<E> {
  private readonly controls = new Map<string, StyleControl<E>>();

  register(id: string, control: StyleControl<E>, options: { override?: boolean } = {}): boolean {
    const key = id.trim();
    if (!key) throw new Error('控件 id 不能为空');
    if (this.controls.has(key) && !options.override) {
      console.warn(`[webpager] 控件 ${key} 已注册，保留先注册者；需要替换请传 { override: true }`);
      return false;
    }
    this.controls.set(key, { ...control, id: key });
    return true;
  }

  unregister(id: string): boolean {
    return this.controls.delete(id);
  }

  has(id: string): boolean {
    return this.controls.has(id);
  }

  get(id: string): StyleControl<E> | undefined {
    return this.controls.get(id);
  }

  /** 取字段对应控件；字段类型没注册就退化成文本输入，保证面板永远不空 */
  forField(field: CssField): StyleControl<E> {
    return this.controls.get(field.type) ?? this.controls.get('text')!;
  }

  list(): StyleControl<E>[] {
    return [...this.controls.values()];
  }

  clear(): void {
    this.controls.clear();
  }
}

/* ------------------------------------------------------------------ *
 * 内置控件：行为与 v1 的面板一致（输入即预览、change 即提交）
 * ------------------------------------------------------------------ */

function placeholderOf(ctx: StyleControlContext<unknown>): string {
  if (ctx.field.inherited && !ctx.set && ctx.placeholder) return ctx.placeholder;
  return ctx.field.hint ?? '';
}

export const TEXT_CONTROL: StyleControl<unknown> = {
  id: 'text',
  label: '文本',
  render: (ctx) =>
    `<input class="wp-input wp-css-input" data-css="${escapeAttr(ctx.field.prop)}" value="${escapeAttr(ctx.value)}" placeholder="${escapeAttr(
      placeholderOf(ctx)
    )}">`
};

export const NUMBER_CONTROL: StyleControl<unknown> = {
  id: 'number',
  label: '数字',
  render: (ctx) =>
    `<input class="wp-input wp-css-input" data-css="${escapeAttr(ctx.field.prop)}" inputmode="decimal" value="${escapeAttr(
      ctx.value
    )}" placeholder="${escapeAttr(placeholderOf(ctx))}">`
};

export const SELECT_CONTROL: StyleControl<unknown> = {
  id: 'select',
  label: '下拉',
  render: (ctx) =>
    `<select class="wp-select wp-css-input" aria-label="${escapeAttr(ctx.field.label ?? ctx.field.prop)}" data-css="${escapeAttr(
      ctx.field.prop
    )}">
       <option value="">${ctx.field.inherited ? '继承' : '默认'}</option>
       ${(ctx.field.options ?? [])
         .map((option) => `<option value="${escapeAttr(option)}" ${ctx.value === option ? 'selected' : ''}>${escapeHtml(option)}</option>`)
         .join('')}
     </select>`
};

/** 文本输入 + 取色器：取色器只认 #rrggbb，其它写法（rgba/变量）仍可直接键入 */
export const COLOR_CONTROL: StyleControl<unknown> = {
  id: 'color',
  label: '颜色',
  render: (ctx) =>
    `<input class="wp-input wp-css-input" data-css="${escapeAttr(ctx.field.prop)}" value="${escapeAttr(ctx.value)}" placeholder="${escapeAttr(
      placeholderOf(ctx)
    )}"><input class="wp-css-color" type="color" data-css-pick="${escapeAttr(ctx.field.prop)}" value="${hexColorOf(
      ctx.value
    )}" aria-label="${escapeAttr(ctx.field.label)} 取色">`
};

/** 注册四个内置控件；外壳启动时调一次 */
export function registerBuiltinControls<E>(registry: StyleControlRegistry<E>): void {
  const asControl = (control: StyleControl<unknown>): StyleControl<E> => control as unknown as StyleControl<E>;
  registry.register('text', asControl(TEXT_CONTROL));
  registry.register('number', asControl(NUMBER_CONTROL));
  registry.register('select', asControl(SELECT_CONTROL));
  registry.register('color', asControl(COLOR_CONTROL));
}

/** 给控件用的字段查询（插件注册字段后能立刻取到） */
export const fieldOf = cssField;
