/**
 * 站点主题面板 View（视图层）。
 *
 * 从 app.ts 抽出的主题面板（色彩 / 正文 / 标题 / 按钮 / 链接 / 边框 + 配色方案）。
 * 遵循 View 生命周期：html() 出模板、bind() 挂事件并登记 teardown、syncRow() 局部对齐控件。
 * 宿主能力收在 ThemePanelHost 窄端口里，本模块不认识 EditorApp。
 */
import { View } from './View';
import {
  DEFAULT_THEME,
  SCHEMES,
  applyPreset,
  getPreset,
  getThemeValue,
  matchPreset,
  sanitizeThemeField,
  setThemeValue,
  THEME_PRESETS,
  type SiteTheme,
  type ThemeFieldKind,
  type ThemeScheme
} from '../model/theme';
import { HEADING_LABELS, resolveColorPreview, SCHEME_LABEL, SCHEME_OPTIONS, WEIGHT_OPTIONS } from './themeTokens';
import { escapeAttr, escapeHtml, hexColorOf } from '../util/escape';

export interface ThemePanelHost {
  t(path: string, params?: Record<string, string | number>): string;
  theme(): SiteTheme;
  commitTheme(mutate: (theme: SiteTheme) => SiteTheme): void;
  toast(text: string): void;
  previewDark: boolean;
  themeToggleIds(): string[];
  placeThemeToggle(): void;
}

/** 主题面板：模板与事件都在这里，app.ts 只留委托 */
export class ThemePanelView extends View<void, ThemePanelHost> {
  constructor(host: ThemePanelHost) { super(host); }

  /** 生成面板 HTML（不依赖挂载） */
  html(): string {
    return this.panelHtml();
  }

  /** 绑定事件到容器；重复调用会累积监听，调用方负责先清理 */
  bind(container: HTMLElement, rerender: () => void): void {
    this.clearListeners();
    this.bindThemePanel(container, rerender);
  }

  /** 局部同步一行控件（不重绘面板，保住焦点） */
  syncRow(path: string, value: string, container: HTMLElement): void {
    this.syncThemeRow(path, value, container);
  }

  protected override onRender(): void {
    // 主题面板由外部容器承载 onRender 留空；实际渲染走 html()/bind()
  }

  private themeRowHtml(
    path: string,
    label: string,
    kind: ThemeFieldKind,
    extra: { hint?: string; options?: Array<[string, string]> } = {}
  ): string {
    const theme = this.host.theme();
    const value = getThemeValue(theme, path);
    const fallback = getThemeValue(DEFAULT_THEME, path) || (kind === 'color' ? '#000000' : '');
    const data = `data-theme="${path}" data-theme-kind="${kind}" data-theme-fallback="${escapeAttr(fallback)}"`;
    const control = extra.options
      ? `<select class="wp-select wp-css-input" ${data}>${extra.options
          .map(([optionValue, optionLabel]) => `<option value="${optionValue}" ${value === optionValue ? 'selected' : ''}>${escapeHtml(this.host.t(optionLabel))}</option>`)
          .join('')}</select>`
      : `<input class="wp-input wp-css-input" ${data} value="${escapeAttr(value)}" placeholder="${escapeAttr(extra.hint ?? '')}">`;
    const picker =
      kind === 'color'
        ? `<input class="wp-css-color" type="color" data-theme-pick="${path}" value="${hexColorOf(resolveColorPreview(theme, value))}" aria-label="${escapeAttr(this.host.t(label + ' 取色'))}">`

        : '';
    return `<div class="wp-css-row ${value ? 'is-set' : ''}">
      <label class="wp-css-label" title="${escapeAttr(path)}">${escapeHtml(this.host.t(label))}</label>
      <span class="wp-css-controls">${control}${picker}
        <button class="wp-css-reset" type="button" data-theme-reset="${path}" title="${escapeAttr(this.host.t('恢复默认值'))}">↺</button>
      </span>
    </div>`;
  }

  /** 站点主题面板：色彩 / 正文 / 标题 / 按钮 / 链接 / 边框，字段对齐 GrapesJS Studio 的 Global Styles */
  private panelHtml(): string {
    const theme = this.host.theme();
    const colorKeys: Array<[string, string]> = [['colors.primary', '主色'], ['colors.secondary', '辅色'], ['colors.accent', '强调'], ['colors.success', '成功'], ['colors.warning', '警告'], ['colors.error', '错误']];

    const swatches = colorKeys
      .map(([path, label]) => {
        const value = getThemeValue(theme, path);
        return `<div class="wp-theme-swatch" data-theme-swatch="${path}">
          <span class="wp-theme-chip" style="background:${escapeAttr(resolveColorPreview(theme, value))}"></span>
          <div class="wp-theme-swatch-body">
            <span class="wp-theme-swatch-label">${label}</span>
            ${this.themeRowHtml(path, '数值', 'color', { hint: '#0d9488 或 var(--…)' })}
          </div>
        </div>`;
      })
      .join('');

    const headingBlocks = HEADING_LABELS.map(([key, label]) => {
      const fontSize = getThemeValue(theme, `headings.${key}.fontSize`);
      return `<details class="wp-css-group">
        <summary>${label}<span class="wp-chip">${escapeHtml(fontSize)}</span></summary>
        <div class="wp-css-body">
          ${this.themeRowHtml(`headings.${key}.color`, '颜色', 'color', { hint: '留空则继承正文颜色' })}
          ${this.themeRowHtml(`headings.${key}.fontSize`, '字号', 'length')}
          ${this.themeRowHtml(`headings.${key}.lineHeight`, '行高', 'raw')}
          ${this.themeRowHtml(`headings.${key}.fontWeight`, '字重', 'weight', { options: WEIGHT_OPTIONS })}
        </div>
      </details>`;
    }).join('');

    const active = matchPreset(theme);
    const presets = THEME_PRESETS.map((preset) => {
      const dots = [
        preset.patch.colors?.primary ?? theme.colors.primary,
        preset.patch.colors?.accent ?? theme.colors.accent,
        preset.patch.dark?.background ?? preset.patch.body?.background ?? theme.body.background,
        preset.patch.body?.color ?? theme.body.color
      ]
        .map((color) => `<i style="background:${escapeAttr(color)}"></i>`)
        .join('');
      const schemeLabel =
        preset.scheme === 'dark' ? this.host.t('深色') : preset.scheme === 'auto' ? this.host.t('跟随') : this.host.t('浅色');
      return `<button class="wp-preset ${active?.id === preset.id ? 'is-active' : ''}" type="button"
        data-theme-preset="${preset.id}" aria-pressed="${active?.id === preset.id}" title="${escapeAttr(this.host.t(preset.note))}">
        <span class="wp-preset-dots">${dots}</span>
        <span class="wp-preset-meta">
          <span class="wp-preset-name">${escapeHtml(this.host.t(preset.name))}</span>
          <span class="wp-preset-note">${schemeLabel} · ${escapeHtml(this.host.t(preset.note))}</span>
        </span>
      </button>`;
    }).join('');

    const scheme = theme.scheme;
    const toggleCount = this.host.themeToggleIds().length;
    const schemeSeg = SCHEME_OPTIONS.map(
      ([value, label, hint]) => `<button class="wp-scheme-opt ${scheme === value ? 'is-active' : ''}" type="button"
        data-theme-scheme="${value}" aria-checked="${scheme === value}" role="radio" title="${escapeAttr(hint)}">${label}</button>`
    ).join('');

    return `
      <details class="wp-section" open>
        <summary>${this.host.t('配色方案')}<span class="wp-chip">${THEME_PRESETS.length} 套</span></summary>
        <div class="wp-section-body">
          <div class="wp-preset-grid">${presets}</div>
          <span class="wp-empty-hint">${this.host.t('套用只换配色，字号、字体、圆角与标题排版保持你当前设置；之后可以逐项微调。')}</span>
        </div>
      </details>
      <details class="wp-section" open>
        <summary>${this.host.t('色彩模式')}<span class="wp-chip">${SCHEME_LABEL[scheme]}</span></summary>
        <div class="wp-section-body">
          <div class="wp-scheme-seg" role="radiogroup" aria-label="${escapeAttr(this.host.t('色彩模式'))}">${schemeSeg}</div>
          <span class="wp-empty-hint">${
            scheme === 'auto'
              ? '导出后由浏览器的 <code>prefers-color-scheme</code> 决定；画布按当前系统偏好预览。'
              : scheme === 'dark'
                ? '站点固定深色；下方「深色模式」的三项决定底色、文字与边框。'
                : scheme === 'switch'
                  ? `页面上放一个切换按钮（<code>.wp-theme-toggle</code>），访问者自己点；首次跟随系统，选过就记住。<code>dark:</code> 工具类跟着 <code>&lt;html class="dark"&gt;</code> 一起翻。`
                  : '站点固定浅色；深色值仍会保留，切到深色模式即可用。'
          }</span>
          ${scheme === 'switch' ? `<div class="wp-theme-actions">
            <button class="wp-btn" type="button" id="wp-place-toggle">${toggleCount ? '重新放置切换按钮' : '在页面上放切换按钮'}</button>
            <span class="wp-empty-hint">${toggleCount ? `已放置 ${toggleCount} 个` : '会插进页面的 header 末尾，没有 header 就插到页面顶部'}</span>
          </div>` : ''}
        </div>
      </details>
      <details class="wp-section" open>
        <summary>${this.host.t('色彩')}<span class="wp-chip">${this.host.t('色彩数', { count: 6 })}</span></summary>
        <div class="wp-section-body"><div class="wp-theme-grid">${swatches}</div>
          <span class="wp-empty-hint">${this.host.t('主色会串起按钮、链接、表单焦点；所有色值同时落成 ')}<code>--wp-color-*</code>${this.host.t(' 变量，自己写的样式也能直接引用。')}</span>
        </div>
      </details>
      <details class="wp-section" open>
        <summary>${this.host.t('正文')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('body.background', '页面背景', 'color')}
          ${this.themeRowHtml('body.color', '文字颜色', 'color')}
          ${this.themeRowHtml('body.fontSize', '字号', 'length')}
          ${this.themeRowHtml('body.lineHeight', '行高', 'raw', { hint: '1.6' })}
          ${this.themeRowHtml('body.fontFamily', '字体', 'font', { hint: 'system-ui, sans-serif' })}
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.host.t('深色模式 ')}<span class="wp-chip">${this.host.t('底色 · 文字 · 边框')}</span></summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('dark.background', '深色底色', 'color')}
          ${this.themeRowHtml('dark.color', '深色文字', 'color')}
          ${this.themeRowHtml('dark.border', '深色边框', 'color')}
          <span class="wp-empty-hint">${this.host.t('深色模式只换这三项，主色与强调色沿用「色彩」里的值——所以选方案时要注意它在深浅两种底上都够亮 / 够暗。')}</span>
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.host.t('标题 ')}<span class="wp-chip">H1–H6</span></summary>
        <div class="wp-section-body wp-css-panel">${headingBlocks}</div>
      </details>
      <details class="wp-section">
        <summary>${this.host.t('按钮')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('button.background', '背景', 'color', { hint: '默认跟随主色' })}
          ${this.themeRowHtml('button.color', '文字', 'color')}
          ${this.themeRowHtml('button.radius', '圆角', 'length')}
          ${this.themeRowHtml('button.fontWeight', '字重', 'weight', { options: WEIGHT_OPTIONS })}
          <span class="wp-empty-hint">${this.host.t('作用在基础组件里的 ')}<code>.wp-t-btn</code>${this.host.t('；自带类名的按钮不受影响。')}</span>
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.host.t('链接')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('link.color', '颜色', 'color', { hint: '默认跟随主色' })}
          ${this.themeRowHtml('link.decoration', '下划线', 'decoration', {
            options: [
              ['none', '无'],
              ['underline', '下划线']
            ]
          })}
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.host.t('边框')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('border.color', '颜色', 'color')}
          ${this.themeRowHtml('border.radius', '圆角', 'length')}
        </div>
      </details>
      <div class="wp-theme-actions">
        <button class="wp-btn" type="button" id="wp-theme-reset-all">${this.host.t('恢复默认主题')}</button>
        <span class="wp-empty-hint">${this.host.t('主题只写“元素默认值”，节点上的类名与样式面板永远优先。')}</span>
      </div>`;
  }

  private bindThemePanel(container: HTMLElement, rerender: () => void): void {
    // 套用方案：整份主题入一次撤销
    for (const button of container.querySelectorAll<HTMLElement>('[data-theme-preset]')) {
      this.on(button, 'click', () => {
        const id = button.dataset.themePreset ?? '';
        const preset = getPreset(id);
        if (!preset) return;
        this.host.commitTheme((theme) => applyPreset(theme, preset));
        rerender();
        this.host.toast(this.host.t('已套用「{name}」', { name: preset.name }));
      });
    }

    // 色彩模式：浅色 / 深色 / 跟随系统 / 页内切换
    for (const button of container.querySelectorAll<HTMLElement>('[data-theme-scheme]')) {
      this.on(button, 'click', () => {
        const scheme = button.dataset.themeScheme ?? '';
        if (scheme === this.host.theme().scheme) return;
        if (!SCHEMES.includes(scheme as ThemeScheme)) return;
        this.host.commitTheme((theme) => ({ ...theme, scheme: scheme as ThemeScheme }));
        // 选「页内切换」就顺手把按钮放上去，用户不用再找一次；已放过的只重渲染面板
        if (scheme === 'switch') this.host.previewDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        rerender();
        if (scheme === 'switch' && this.host.themeToggleIds().length === 0) this.host.placeThemeToggle();
      });
    }

    const placeToggle = container.querySelector<HTMLElement>('#wp-place-toggle');
    if (placeToggle) this.on(placeToggle, 'click', () => {
      if (this.host.themeToggleIds().length > 0) {
        this.host.toast('页面上已有切换按钮，直接在画布上点它就能预览');
        return;
      }
      this.host.placeThemeToggle();
    });

    for (const control of container.querySelectorAll<HTMLElement>('[data-theme]')) {
      const path = control.dataset.theme ?? '';
      const kind = (control.dataset.themeKind ?? 'raw') as ThemeFieldKind;
      const fallback = control.dataset.themeFallback ?? '';
      this.on(control, 'change', () => {
        const raw = control instanceof HTMLInputElement || control instanceof HTMLSelectElement ? control.value : '';
        const next = sanitizeThemeField(kind, raw, fallback);
        this.host.commitTheme((theme) => setThemeValue(theme, path, next));
        this.syncThemeRow(path, next, container);
      });
    }

    // 取色器要实时跟手：`input` 每次拖动都触发，change 只在松手时触发
    for (const picker of container.querySelectorAll<HTMLInputElement>('[data-theme-pick]')) {
      const path = picker.dataset.themePick ?? '';
      this.on(picker, 'input', () => {
        this.host.commitTheme((theme) => setThemeValue(theme, path, picker.value));
        this.syncThemeRow(path, picker.value, container);
      });
    }

    for (const button of container.querySelectorAll<HTMLElement>('[data-theme-reset]')) {
      this.on(button, 'click', () => {
        const path = button.dataset.themeReset ?? '';
        const fallback = getThemeValue(DEFAULT_THEME, path);
        this.host.commitTheme((theme) => setThemeValue(theme, path, fallback));
        this.syncThemeRow(path, fallback, container);
      });
    }

    const resetAll = container.querySelector<HTMLElement>('#wp-theme-reset-all');
    if (resetAll) this.on(resetAll, 'click', () => {
      this.host.commitTheme(() => structuredClone(DEFAULT_THEME));
      rerender();
      this.host.toast('已恢复默认主题');
    });
  }

  /** 不重绘面板，只把同行控件与色卡对齐到新值——否则每改一项都会丢焦点 */
  private syncThemeRow(path: string, value: string, container: HTMLElement): void {
    const preview = resolveColorPreview(this.host.theme(), value);
    for (const el of container.querySelectorAll<HTMLElement>(`[data-theme="${path}"], [data-theme-pick="${path}"]`)) {
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
        el.value = el.hasAttribute('data-theme-pick') ? hexColorOf(preview) : value;
      }
    }
    const swatch = container.querySelector<HTMLElement>(`[data-theme-swatch="${path}"] .wp-theme-chip`);
    if (swatch) swatch.style.background = preview;
    for (const row of container.querySelectorAll<HTMLElement>(`[data-theme="${path}"]`)) {
      row.closest('.wp-css-row')?.classList.toggle('is-set', value !== '');
    }
  }

  /** 读画布上该节点的计算值，用于"继承自父级 / 默认值"提示 */
}
