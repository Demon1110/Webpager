/**
 * i18n 文案键化（借鉴清单第 15 项）。
 * 覆盖：嵌套键 / 回退 / 插值 / addMessages 合并 / 配置注入 / 界面切换。
 */
import { describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { resolveEditorConfig } from '../src/editor/core/config';
import { I18n } from '../src/editor/core/i18n';
import { EN_MESSAGES } from '../src/editor/i18n/locales/en';
import { BUNDLED_LOCALES, DEFAULT_MESSAGES } from '../src/editor/i18n/messages';
import { createEmptyProject } from '../src/editor/model/project';

describe('I18n 内核', () => {
  it('嵌套键按点路径取值，缺失回退到 fallback，再缺返回 key', () => {
    const i18n = new I18n({
      locale: 'en-US',
      messages: {
        'zh-CN': { a: { b: '中文' }, onlyZh: '只有中文' },
        'en-US': { a: { b: 'English' } }
      }
    });
    expect(i18n.t('a.b')).toBe('English');
    expect(i18n.t('onlyZh')).toBe('只有中文');
    expect(i18n.t('nope.missing')).toBe('nope.missing');
    expect(i18n.has('a.b')).toBe(true);
    expect(i18n.has('onlyZh', 'en-US')).toBe(false);
  });

  it('插值替换 {name}，未提供的占位原样保留', () => {
    const i18n = new I18n({ messages: { 'zh-CN': { msg: '共 {count} 项，{other}' } } });
    expect(i18n.t('msg', { count: 3 })).toBe('共 3 项，{other}');
  });

  it('缺文案时兜底返回键本身，也要完成插值', () => {
    const i18n = new I18n();
    expect(i18n.t('本页签由插件 {name} 提供', { name: 'notes' })).toBe('本页签由插件 notes 提供');
    expect(i18n.t('unknown.key {name}', { name: 'x' })).toBe('unknown.key x');
  });

  it('addMessages 深合并：覆盖同名键、保留兄弟键', () => {
    const i18n = new I18n({ messages: { 'zh-CN': { a: { b: '旧', c: '留' } } } });
    i18n.addMessages('zh-CN', { a: { b: '新' } });
    expect(i18n.t('a.b')).toBe('新');
    expect(i18n.t('a.c')).toBe('留');
    i18n.addMessages('ja-JP', { header: { undo: '元に戻す' } });
    i18n.setLocale('ja-JP');
    expect(i18n.t('header.undo')).toBe('元に戻す');
    // 当前实例没有配中文 header，ja 缺的键继续回退，最后返回 key
    expect(i18n.t('header.redo')).toBe('header.redo');
  });

  it('setLocale 触发订阅，返回的取消函数生效', () => {
    const i18n = new I18n();
    const seen: string[] = [];
    const off = i18n.onChange((locale) => seen.push(locale));
    i18n.setLocale('en-US');
    i18n.setLocale('en-US');
    off();
    i18n.setLocale('zh-CN');
    expect(seen).toEqual(['en-US']);
  });

  it('内置文案包：英文覆盖全部中文键（允许多出，不许缺失）', () => {
    const keysOf = (bundle: unknown, prefix = ''): string[] =>
      Object.entries(bundle as Record<string, unknown>).flatMap(([key, value]) =>
        typeof value === 'string' ? [`${prefix}${key}`] : keysOf(value, `${prefix}${key}.`)
      );
    const zh = new Set(keysOf(DEFAULT_MESSAGES['zh-CN']));
    const en = new Set(keysOf(EN_MESSAGES));
    const missing = [...zh].filter((key) => !en.has(key));
    expect(missing).toEqual([]);
  });

  it('中文原文即键的界面文案能查到英文', () => {
    const i18n = new I18n({ locale: 'en-US', messages: { ...DEFAULT_MESSAGES, 'en-US': EN_MESSAGES } });
    expect(i18n.t('删除节点')).toBe('Delete node');
    expect(i18n.t('节点数', { count: 3 })).toBe('3 nodes');
  });

  it('主包只带中文：英文靠 webpager/locales/en 单独引入', () => {
    expect(BUNDLED_LOCALES).toEqual(['zh-CN']);
    expect(DEFAULT_MESSAGES['en-US']).toBeUndefined();
  });

});

describe('配置与界面', () => {
  it('EditorConfig 的 locale / messages 进解析结果', () => {
    const resolved = resolveEditorConfig({ locale: 'en-US', messages: { 'en-US': { header: { undo: 'Back' } } } });
    expect(resolved.locale).toBe('en-US');
    expect(resolved.messages['en-US']).toMatchObject({ header: { undo: 'Back' } });
  });

  it('EditorApp 跟随 locale 渲染，setLocale 后页签与图标按钮提示变英文', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = new EditorApp(host, createEmptyProject(), { locale: 'en-US', messages: { 'en-US': EN_MESSAGES } });
    const tabText = () =>
      [...host.querySelectorAll<HTMLElement>('[data-insp-tab="element"]')].map((el) => el.textContent?.trim())[0];
    // 顶栏图标按钮只放图标，文案走 title / aria-label（`relabel()` 只刷新 aria-label 与 tip）
    const exportBtn = () => host.querySelector<HTMLElement>('#wp-export');

    expect(tabText()).toBe('Element');
    expect(exportBtn()?.getAttribute('aria-label')).toBe('Export site');
    expect(exportBtn()?.getAttribute('title')).toBe('Export site');
    expect(document.documentElement.lang).toBe('en-US');

    app.setLocale('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(tabText()).toBe('元素设置');
    expect(exportBtn()?.getAttribute('aria-label')).toBe('导出站点');
    expect(exportBtn()?.getAttribute('title')).toBe('导出站点');
    app.destroy();
  });
});
