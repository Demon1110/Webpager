/**
 * 左栏「站点设置」内容：站点基础信息 + 导航 + 全局样式集。
 * 只拼 HTML，不碰工程；保存与规则编辑由 EditorApp 绑定。
 */
import type { SiteMeta } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface SitePanelContext {
  t: (key: string) => string;
  name: string;
  site: SiteMeta;
  themeHtml?: string;
  navHtml: string;
  stylesHtml: string;
}

const LANGUAGES: Array<[string, string]> = [
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어']
];

export function sitePanelHtml({ t, name, site, themeHtml, navHtml, stylesHtml }: SitePanelContext): string {
  const languageOptions = LANGUAGES.map(
    ([value, label]) => `<option value="${value}"${(site.lang ?? 'zh-CN') === value ? ' selected' : ''}>${label}</option>`
  ).join('');
  return `<div class="wp-site-panel">
      ${themeHtml ?? ''}
      <section class="wp-site-block" data-site-info>
        <div class="wp-pages-head">
          <span class="wp-pages-title">${t('站点信息')}</span>
        </div>
        <div class="wp-site-fields">
          <label class="wp-site-field">
            <span>${t('站点名称')}</span>
            <input class="wp-input" data-site-field="name" maxlength="80" value="${escapeAttr(name)}">
          </label>
          <label class="wp-site-field">
            <span>${t('站点描述')}</span>
            <textarea class="wp-textarea" data-site-field="description" rows="3" placeholder="${escapeAttr(
              t('页面没有单独描述时，导出为站点默认描述。')
            )}">${escapeHtml(site.description ?? '')}</textarea>
          </label>
          <label class="wp-site-field">
            <span>${t('站点语言')}</span>
            <select class="wp-select" data-site-field="lang">${languageOptions}</select>
          </label>
          <p class="wp-empty-hint">${t('站点名称同时用于编辑器顶栏；语言写进导出页的 html lang。')}</p>
        </div>
      </section>
      ${navHtml}
      ${stylesHtml}
      <span class="wp-empty-hint wp-site-foot">${t('站点导航与全局规则跨页共享；单页规则仍在「页面与图层」。')}</span>
    </div>`;
}
