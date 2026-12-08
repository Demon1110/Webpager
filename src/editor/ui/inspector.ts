/**
 * 检查器视图（外壳与元素面板模板）。
 *
 * 这里只做排版：数据（节点、片段定义、素材、断点、四个子面板的 HTML）由宿主交进来。
 * 之所以把子面板留成"字符串进、字符串出"，是因为它们各自还有一整套绑定逻辑，
 * 一次搬完会让这一刀变得不可验证——分批搬，每批都能单独跑绿。
 */
import type { AssetMeta, ElementNode, SpacingToken, StyleIntent } from '../model/types';
import { MOTION_EASINGS, MOTION_PRESETS, MOTION_TRIGGERS } from '../motion/motion';
import { escapeAttr, escapeHtml } from '../util/escape';

export const SPACING_OPTIONS: { value: SpacingToken; label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'xs', label: 'XS · 4' },
  { value: 'sm', label: 'SM · 8' },
  { value: 'md', label: 'MD · 16' },
  { value: 'lg', label: 'LG · 24' },
  { value: 'xl', label: 'XL · 40' }
];

export const SWATCHES = ['#134e4a', '#0f766e', '#0d9488', '#14b8a6', '#ea580c', '#dc2626', '#475569', '#ffffff'];

export type Translate = (path: string, params?: Record<string, string | number>) => string;

export interface InspectorTabSpec {
  id: string;
  label: string;
  title: string;
}

/** 页签条：内置三个 + 插件注册的（`plugin:<id>`） */
export function inspectorTabsHtml(opts: {
  t: Translate;
  activeTab: string;
  hasElement: boolean;
  /** 页面设置搬到左栏后，右检查器不再显示 page 页签 */
  showPage?: boolean;
  pluginTabs: Array<InspectorTabSpec & { needsSelection?: boolean }>;
}): string {
  const { t, activeTab, hasElement } = opts;
  const showPage = opts.showPage !== false;
  const tab = (id: string, label: string, hint: string, disabled = false) => `
      <button class="wp-insp-tab" type="button" role="tab" data-insp-tab="${escapeAttr(id)}"
        aria-selected="${activeTab === id}" aria-label="${escapeAttr(label)}" ${disabled ? 'disabled' : ''}
        title="${escapeAttr(hint)}">${escapeHtml(label)}</button>`;
  const pluginTabs = opts.pluginTabs
    .map((item) => tab(`plugin:${item.id}`, item.label, item.title, Boolean(item.needsSelection) && !hasElement))
    .join('');
  return `<div class="wp-insp-tabs" role="tablist" aria-label="${escapeAttr(t('tabs.aria'))}">
      ${showPage ? tab('page', t('tabs.page'), t('tabHints.page')) : ''}
      ${tab('theme', t('tabs.theme'), t('tabHints.theme'))}
      ${tab('element', t('tabs.element'), t('tabHints.element'), !hasElement)}
      ${tab('props', t('tabs.props'), t('tabHints.props'), !hasElement)}
      ${pluginTabs}
    </div>`;
}

/** 检查器头部：标题 + 副标题（元素模式另有节点操作按钮） */
export function inspectorHeadHtml(opts: { title: string; sub: string; actions?: string }): string {
  if (!opts.actions) {
    return `<div class="wp-inspector-head">
            <h2 class="wp-inspector-title">${opts.title}</h2>
            <p class="wp-inspector-sub">${opts.sub}</p>
          </div>`;
  }
  return `<div class="wp-inspector-head">
        <div class="wp-inspector-head-row">
          <h2 class="wp-inspector-title">${opts.title}</h2>
          <div class="wp-node-actions">${opts.actions}</div>
        </div>
        <p class="wp-inspector-sub">${opts.sub}</p>
      </div>`;
}

/** 片段实例的「来自 X · 节点 id」副标题 */
export function elementSubtitle(node: ElementNode, sourceFragmentName: string | null): string {
  return `${sourceFragmentName ? `来自 ${escapeHtml(sourceFragmentName)} · ` : ''}${node.id}`;
}

export interface BreakpointInfo {
  id: string;
  label: string;
  width: number | string;
  range: string;
}

export interface ElementInspectorInput {
  t: Translate;
  node: ElementNode;
  /** 片段定义：有就是片段实例，多出参数与插槽两段 */
  fragment: {
    params: Array<{ key: string; label: string; type?: string; min?: number; max?: number; maxLength?: number }>;
    slots: Array<{ name: string; label: string; maxItems: number }>;
  } | null;
  sourceFragmentName: string | null;
  asset: AssetMeta | null;
  features: { saveFragment: boolean };
  breakpoints: BreakpointInfo[];
  /** 类名里已有 `sm:hidden` 之类的冲突提示 */
  classHiddenBpIds: string[];
  breakpointLabel(bp: string): string;
  /** 该节点（或其子节点）能否被素材替换图片 */
  imageReplaceable: boolean;
  /** `node.deinteracted` 时的提示 HTML，空串表示没有 */
  deinteractedNotice: string;
  tabs: string;
  /** 三个子面板：本批仍由宿主渲染（属性段已独立成页签） */
  classPanel: string;
  cssPanel: string;
  textPanel: string;
}

export interface ElementPropsInspectorInput {
  t: Translate;
  node: ElementNode;
  sourceFragmentName: string | null;
  tabs: string;
  attrsPanel: string;
}

/** 元素模式整块内容（头部 / 图层 / 片段参数 / 子面板 / 响应式 / 快捷样式 / 图片 / 动效 / 更多） */
export function elementInspectorHtml(input: ElementInspectorInput): string {
  const { t, node, fragment, asset, features, breakpoints } = input;
  const intent = node.intent ?? {};

  const actions = ['up', 'down', 'duplicate', 'delete']
    .map((action) => {
      const key = action === 'up' ? '上移' : action === 'down' ? '下移' : action === 'duplicate' ? '复制节点' : '删除节点';
      const glyph = action === 'up' ? '↑' : action === 'down' ? '↓' : action === 'duplicate' ? '⧉' : '✕';
      const extra = action === 'delete' ? ' wp-icon-btn--danger' : '';
      return `<button class="wp-icon-btn${extra}" type="button" data-node-action="${action}" title="${escapeAttr(
        t(key)
      )}" aria-label="${escapeAttr(t(key))}">${glyph}</button>`;
    })
    .join('');

  const paramsHtml = fragment
    ? fragment.params
        .map((spec) => {
          const value = node.props?.[spec.key];
          if (spec.type === 'boolean') {
            return `<label class="wp-field"><span>${spec.label}</span>
                <input type="checkbox" data-prop="${spec.key}" ${value ? 'checked' : ''}></label>`;
          }
          if (spec.type === 'richText') {
            return `<label class="wp-field"><span>${spec.label}</span>
                <textarea class="wp-textarea" data-prop="${spec.key}">${escapeHtml(String(value ?? ''))}</textarea></label>`;
          }
          if (spec.type === 'number') {
            return `<label class="wp-field"><span>${spec.label}</span>
                <input class="wp-input" type="number" data-prop="${spec.key}" min="${spec.min ?? 0}" max="${
                  spec.max ?? 99
                }" value="${Number(value ?? 0)}"></label>`;
          }
          return `<label class="wp-field"><span>${spec.label}</span>
              <input class="wp-input" type="text" data-prop="${spec.key}" maxlength="${
                spec.maxLength ?? 120
              }" value="${escapeAttr(String(value ?? ''))}"></label>`;
        })
        .join('')
    : '';

  const slotHtml = fragment?.slots.length
    ? fragment.slots
        .map((spec) => {
          const used = (node.slots?.[spec.name] ?? []).length;
          return `<div class="wp-row"><span class="wp-chip ${used ? '' : 'wp-chip--warn'}">${spec.label} · ${used}/${
            spec.maxItems
          }</span></div>`;
        })
        .join('')
    : '';

  const spacingSelect = (key: keyof StyleIntent, label: string) => `
      <label class="wp-field"><span>${label}</span>
        <select class="wp-select" data-intent="${key}">
          <option value="">${t('默认')}</option>
          ${SPACING_OPTIONS.map(
            (option) => `<option value="${option.value}" ${intent[key] === option.value ? 'selected' : ''}>${
              option.label
            }</option>`
          ).join('')}
        </select></label>`;

  const hiddenIds = node.hidden ?? [];
  const conflicts = input.classHiddenBpIds;

  return `${inspectorHeadHtml({
    title: `&lt;${escapeHtml(node.tag)}&gt;`,
    sub: elementSubtitle(node, input.sourceFragmentName),
    actions
  })}

      ${input.deinteractedNotice}

      ${input.tabs}

      <details class="wp-section" open><summary>${t('section.layers')}</summary>
        <div class="wp-section-body">
          <label class="wp-field"><span>${t('图层名')}</span>
            <input class="wp-input" id="wp-layer-name" maxlength="24" value="${escapeAttr(node.name ?? '')}" placeholder="${escapeAttr(
              node.tag
            )}"></label>
          <label class="wp-attr-check"><input type="checkbox" id="wp-layer-locked" ${
            node.locked ? 'checked' : ''
          }> <span>${t('锁定（画布上不可点选）')}</span></label>
          <label class="wp-attr-check"><input type="checkbox" id="wp-layer-visible" ${
            node.visible === false ? '' : 'checked'
          }> <span>${t('可见（关掉后导出为 hidden）')}</span></label>
        </div>
      </details>

      ${
        fragment
          ? `<details class="wp-section" open><summary>${t('section.fragmentParams')}</summary><div class="wp-section-body">${
              paramsHtml || `<span class="wp-empty-hint">${t('section.fragmentEmpty')}</span>`
            }${slotHtml}</div></details>`
          : ''
      }

      ${input.classPanel}
      ${input.cssPanel}
      ${input.textPanel}

      ${
        fragment
          ? ''
          : `<details class="wp-section"><summary>${t('section.responsiveHidden')}${
              hiddenIds.length ? ` · ${hiddenIds.map((bp) => input.breakpointLabel(bp)).join(' / ')}` : ''
            }</summary><div class="wp-section-body">
              <div class="wp-bp-grid">
                ${breakpoints
                  .map(
                    (device) => `<label class="wp-bp-item"><input type="checkbox" data-hidden="${escapeAttr(device.id)}" ${
                      hiddenIds.includes(device.id) ? 'checked' : ''
                    }><span>${escapeHtml(`${device.label || device.id} ${device.width}`)}</span></label>`
                  )
                  .join('')}
              </div>
              <span class="wp-empty-hint">勾选后在对应档隐藏：${breakpoints
                .map((device) => `${escapeHtml(device.id)} ${escapeHtml(device.range)}`)
                .join(' · ')}。画布切到该档即可预览，“自适应”档显示全部节点。</span>
              ${
                conflicts.length > 0
                  ? `<span class="wp-empty-hint wp-conflict">类名里已有 ${conflicts
                      .map((bp) => `${bp}:hidden`)
                      .join('、')}：两套机制同时生效时由层序决定（site.css 在 utilities.css 之后）。</span>`
                  : ''
              }
            </div></details>`
      }

      <details class="wp-section"><summary>${t('section.quickStyle')}</summary><div class="wp-section-body">
        ${spacingSelect('paddingY', '上下内边距')}
        ${spacingSelect('paddingX', '左右内边距')}
        ${spacingSelect('marginY', '上下外边距')}
        ${spacingSelect('gap', '子项间距')}
        ${spacingSelect('radius', '圆角')}
        <label class="wp-field"><span>${t('文字对齐')}</span>
          <select class="wp-select" data-intent="textAlign">
            <option value="">${t('默认')}</option>
            <option value="left" ${intent.textAlign === 'left' ? 'selected' : ''}>${t('左')}</option>
            <option value="center" ${intent.textAlign === 'center' ? 'selected' : ''}>${t('居中')}</option>
            <option value="right" ${intent.textAlign === 'right' ? 'selected' : ''}>${t('右')}</option>
          </select></label>
        <label class="wp-field"><span>${t('文字颜色')}</span>
          <input class="wp-input" type="color" data-intent-color="textColor" value="${intent.textColor ?? '#134e4a'}"></label>
        <label class="wp-field"><span>${t('背景颜色')}</span>
          <input class="wp-input" type="color" data-intent-color="background" value="${
            intent.background && intent.background.type === 'color' ? intent.background.value : '#ffffff'
          }"></label>
        <div class="wp-swatches">
          ${SWATCHES.map(
            (color) =>
              `<button class="wp-swatch" type="button" data-swatch="${color}" style="background:${color}" aria-label="${escapeAttr(
                t('使用 ${color}')
              )}"></button>`
          ).join('')}
        </div>
        <span class="wp-empty-hint">${t('间距与圆角在 Tailwind 节点上改写 utility 类，其余落覆盖类；颜色一律覆盖类。')}</span>
      </div></details>

      ${
        asset
          ? `<details class="wp-section" open><summary>${t('section.image')}</summary><div class="wp-section-body">
              <label class="wp-field"><span>${t('替代文本（alt）')}</span>
                <input class="wp-input" id="wp-alt" value="${escapeAttr(asset.alt)}"></label>
              <div class="wp-row">
                <button class="wp-btn" type="button" id="wp-alt-ok">${t('标记已确认')}</button>
                <button class="wp-btn" type="button" id="wp-alt-deco">${t('装饰性')}</button>
              </div>
              <span class="wp-chip ${asset.altStatus === 'pending' ? 'wp-chip--error' : ''}">alt：${asset.altStatus}</span>
              <span class="wp-chip">${asset.width}×${asset.height} · ${Math.round(asset.bytes / 1024)}KB</span>
            </div></details>`
          : ''
      }

      <details class="wp-section"><summary>${t('section.motion')}${
        node.anim ? ` · ${node.anim.preset}` : ''
      }</summary><div class="wp-section-body">
        <label class="wp-field"><span>${t('预设')}</span>
          <select class="wp-select" data-anim="preset">
            <option value="">${t('无')}</option>
            ${MOTION_PRESETS.map(
              (preset) =>
                `<option value="${preset.value}" ${node.anim?.preset === preset.value ? 'selected' : ''}>${
                  preset.label
                }</option>`
            ).join('')}
          </select></label>
        ${
          node.anim
            ? `<label class="wp-field"><span>${t('触发')}</span>
                <select class="wp-select" data-anim="trigger">
                  ${MOTION_TRIGGERS.map(
                    (trigger) =>
                      `<option value="${trigger.value}" ${node.anim?.trigger === trigger.value ? 'selected' : ''}>${
                        trigger.label
                      }</option>`
                  ).join('')}
                </select></label>
              <div class="wp-row">
                <label class="wp-field"><span>${t('延迟 (ms)')}</span>
                  <input class="wp-input" type="number" min="0" max="2000" step="50" data-anim="delayMs" value="${
                    node.anim.delayMs
                  }"></label>
                <label class="wp-field"><span>${t('时长 (ms)')}</span>
                  <input class="wp-input" type="number" min="200" max="1200" step="50" data-anim="durationMs" value="${
                    node.anim.durationMs
                  }"></label>
              </div>
              <label class="wp-field"><span>${t('缓动')}</span>
                <select class="wp-select" data-anim="easing">
                  ${MOTION_EASINGS.map(
                    (easing) =>
                      `<option value="${easing.value}" ${node.anim?.easing === easing.value ? 'selected' : ''}>${
                        easing.label
                      }</option>`
                  ).join('')}
                </select></label>
              <label class="wp-field" ${node.anim.trigger === 'load' ? 'hidden' : ''}><span>${t('只播一次')}</span>
                <input type="checkbox" data-anim="once" ${
                  node.anim.trigger !== 'load' && node.anim.once ? 'checked' : ''
                }></label>
              <span class="wp-empty-hint">${t('只在导出的站点里生效；画布保持静态终态，几何指纹不受影响。')}</span>`
            : `<span class="wp-empty-hint">${t('选择预设后出现触发方式与时长。')}</span>`
        }
      </div></details>

      <details class="wp-section"><summary>${t('section.more')}</summary><div class="wp-section-body">
        <div class="wp-row">
          ${
            node.tag === 'img' || input.imageReplaceable
              ? `<button class="wp-btn" type="button" data-action="replace-image">${t('更换图片')}</button>`
              : ''
          }
          ${
            features.saveFragment
              ? `<button class="wp-btn" type="button" data-action="save-fragment">${t('另存为片段')}</button>`
              : ''
          }
        </div>
        <span class="wp-empty-hint">${t('插入图片：在左侧「素材库」点选图片，会插到选中节点内部；选中图片节点时则直接替换它。')}</span>
        <span class="wp-empty-hint">${t('“另存为片段”会把当前节点连同整棵子树收进自建片段库（样式转成内联、导航保留占位），下次可整块复用。')}</span>
        <span class="wp-empty-hint">${t('上移、下移、复制、删除在画布选中节点右上角的悬浮工具条上，也可以按 Delete 键删除。')}</span>
      </div></details>
      <p class="wp-empty-hint">${t('站点导航在「页面设置」页签里维护。')}</p>`;
}

/** 属性模式：只放 HTML 标签属性，外观仍在「元素设置」页签 */
export function elementPropsInspectorHtml(input: ElementPropsInspectorInput): string {
  const { t, node } = input;
  return `${inspectorHeadHtml({
    title: `&lt;${escapeHtml(node.tag)}&gt;`,
    sub: elementSubtitle(node, input.sourceFragmentName)
  })}
        ${input.tabs}
        <div class="wp-insp-props">
          ${input.attrsPanel}
          <p class="wp-empty-hint">${t(
            '这里只写 HTML 标签属性（href、alt、data-*、aria-*），外观与布局请回「元素设置」的样式面板。'
          )}</p>
        </div>`;
}

/** 页面模式：页面设置 + 导航编辑器 */
export function pageInspectorHtml(opts: {
  t: Translate;
  elementTag: string | null;
  tabs: string;
  pageSettings: string;
  navEditor: string;
}): string {
  const { t } = opts;
  return `${inspectorHeadHtml({
    title: t('检查器'),
    sub: opts.elementTag ? `当前选中 &lt;${escapeHtml(opts.elementTag)}&gt;` : '未选中节点'
  })}
        ${opts.tabs}
        ${opts.pageSettings}
        ${opts.navEditor}
        <p class="wp-empty-hint">${t(
          '在画布上点选一个节点，或从左侧拖入片段。提示：按住 Alt 拖动画布节点可以调整顺序。'
        )}</p>`;
}

/** 站点主题模式 */
export function themeInspectorHtml(opts: { t: Translate; elementTag: string | null; tabs: string; themePanel: string }): string {
  const { t } = opts;
  return `${inspectorHeadHtml({
    title: t('站点主题'),
    sub: t('全局默认值 · 不影响已设类名的节点')
  })}
        ${opts.tabs}
        <div class="wp-insp-theme">${opts.themePanel}</div>`;
}

/** 插件页签模式：插件自己提供正文，app 只给外壳 */
export function pluginInspectorHtml(opts: {
  t: Translate;
  label: string;
  elementTag: string | null;
  tabs: string;
  /** 整段 `<span class="wp-slot-item" data-slot-item=…>` ，由宿主按插槽上下文拼好 */
  slotItemHtml: string;
}): string {
  return `${inspectorHeadHtml({
    title: escapeHtml(opts.label),
    sub: opts.elementTag ? `当前选中 &lt;${escapeHtml(opts.elementTag)}&gt;` : '未选中节点'
  })}
          ${opts.tabs}
          <div class="wp-insp-plugin-body" id="wp-insp-plugin-body">
            ${opts.slotItemHtml}
          </div>`;
}