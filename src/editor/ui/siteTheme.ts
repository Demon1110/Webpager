import { matchPreset, type SiteTheme } from '../model/theme';
import { escapeAttr, escapeHtml } from '../util/escape';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** 主题摘要：左栏站点设置里只放一眼能看懂的状态，完整编辑在抽屉里 */
export function siteThemeSummaryHtml(opts: { t: Translate; theme: SiteTheme }): string {
  const { t, theme } = opts;
  const preset = matchPreset(theme);
  const scheme =
    theme.scheme === 'dark' ? t('深色') : theme.scheme === 'auto' ? t('跟随系统') : theme.scheme === 'switch' ? t('页内切换') : t('浅色');
  const dots = [theme.colors.primary, theme.colors.accent, theme.body.background, theme.body.color]
    .map((color) => `<i style="background:${escapeAttr(color)}"></i>`)
    .join('');
  return `<section class="wp-site-block" data-site-theme>
    <div class="wp-pages-head"><span class="wp-pages-title">${t('站点主题')}</span><span class="wp-chip">${escapeHtml(
      `${preset ? t(preset.name) : t('自定义')} · ${scheme}`
    )}</span></div>
    <div class="wp-site-theme-preview"><span class="wp-preset-dots">${dots}</span><span>${t('全局配色与排版默认值')}</span></div>
    <button class="wp-btn wp-btn--sm" type="button" data-open-site-theme>${t('打开主题设置')}</button>
  </section>`;
}

export interface SiteThemeDrawerOptions {
  root: HTMLElement;
  t: Translate;
  /** 每次重绘都重新取主题面板 HTML，保证套用方案后立刻反映 */
  themePanel: () => string;
  /** 绑定主题控件；第二个参数用于让抽屉自身重绘 */
  bindPanel: (container: HTMLElement, rerender: () => void) => void;
  onClose?: () => void;
}

export interface SiteThemeDrawer {
  open: () => void;
  close: () => void;
}

/** 右侧宽抽屉：620px，承载完整主题分组，关闭后回调刷新左栏摘要 */
export function createSiteThemeDrawer(opts: SiteThemeDrawerOptions): SiteThemeDrawer {
  const layerHtml = (): string => `<button class="wp-page-drawer-scrim" type="button" data-theme-drawer-close aria-label="${escapeAttr(
    opts.t('关闭')
  )}" tabindex="-1"></button>
    <aside class="wp-page-drawer wp-site-theme-drawer" role="dialog" aria-modal="true" aria-label="${escapeAttr(opts.t('站点主题'))}">
      <header class="wp-page-drawer-head">
        <h2>${opts.t('站点主题')}</h2>
        <button class="wp-icon-btn" type="button" data-theme-drawer-close aria-label="${escapeAttr(opts.t('关闭'))}" title="${escapeAttr(
          opts.t('关闭')
        )}">×</button>
      </header>
      <div class="wp-page-drawer-body"><div class="wp-insp-theme">${opts.themePanel()}</div></div>
    </aside>`;

  const find = (): HTMLElement | null => opts.root.querySelector<HTMLElement>('.wp-site-theme-layer');
  const refresh = (layer: HTMLElement): void => {
    const scrollTop = layer.querySelector<HTMLElement>('.wp-page-drawer-body')?.scrollTop ?? 0;
    layer.innerHTML = layerHtml();
    bind(layer);
    const body = layer.querySelector<HTMLElement>('.wp-page-drawer-body');
    if (body) body.scrollTop = scrollTop;
  };
  const bind = (layer: HTMLElement): void => {
    layer.querySelectorAll('[data-theme-drawer-close]').forEach((button) =>
      button.addEventListener('click', () => close())
    );
    opts.bindPanel(layer, () => refresh(layer));
  };
  const close = (): void => {
    const layer = find();
    if (!layer) return;
    layer.remove();
    opts.onClose?.();
  };
  const open = (): void => {
    opts.root.querySelectorAll('.wp-site-theme-layer').forEach((node) => node.remove());
    const layer = document.createElement('div');
    layer.className = 'wp-page-drawer-layer wp-site-theme-layer';
    layer.innerHTML = layerHtml();
    opts.root.appendChild(layer);
    bind(layer);
    requestAnimationFrame(() => layer.classList.add('is-open'));
  };
  return { open, close };
}
