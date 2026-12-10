/**
 * i18n 内核（参照 grapesjs 的 `messages` / `localeFallback` / `t(key)`）。
 *
 * - 文案按 locale 嵌套成普通对象：`{ header: { undo: '撤销' } }`，键用 `.` 拼路径；
 * - 找不到当前 locale 就按 fallbackLocale 找，再找不到原样返回键名（面板不会空白）；
 * - 插值 `t('page.ruleCount', { count: 3 })` 对应 `"本页 {count}"`；
 * - 插件 `addMessages(locale, messages)` 深合并且**不覆盖**已有同名键之外的兄弟键；
 * - 只做运行时翻译，不碰工程数据：导出的站点文案属于内容，不走 i18n。
 */
export type MessageValue = string | { [key: string]: MessageValue };
export type Messages = { [key: string]: MessageValue };
export type MessageParams = Record<string, string | number>;

export interface I18nOptions {
  locale?: string;
  fallbackLocale?: string;
  messages?: Record<string, Messages>;
}

export const DEFAULT_LOCALE = 'zh-CN';
export const FALLBACK_LOCALE = 'zh-CN';

function flatten(source: Messages, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(source)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out[path] = value;
    else flatten(value, path, out);
  }
  return out;
}

/** 扁平化后按键合并即等价于深合并：`source` 覆盖同名键，兄弟键保留 */

function interpolate(template: string, params?: MessageParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

export class I18n {
  readonly fallbackLocale: string;
  private locale: string;
  private readonly bundles: Record<string, Record<string, string>> = {};
  private readonly listeners = new Set<(locale: string) => void>();

  constructor(options: I18nOptions = {}) {
    this.fallbackLocale = options.fallbackLocale ?? FALLBACK_LOCALE;
    this.locale = options.locale ?? DEFAULT_LOCALE;
    for (const [locale, messages] of Object.entries(options.messages ?? {})) {
      this.bundles[locale] = flatten(messages);
    }
  }

  getLocale(): string {
    return this.locale;
  }

  /** 切换语言；没有对应文案包也允许（会全量回退到 fallback） */
  setLocale(locale: string): void {
    if (!locale || locale === this.locale) return;
    this.locale = locale;
    for (const listener of [...this.listeners]) listener(locale);
  }

  /** 语言或文案变化时回调，返回取消订阅函数 */
  onChange(listener: (locale: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 追加 / 合并文案包（插件用），返回取消不了——文案是全局配置，重载即重置 */
  addMessages(locale: string, messages: Messages): void {
    const current = this.bundles[locale] ?? {};
    // flatten 后按扁平键合并，语义与深合并相同
    this.bundles[locale] = { ...current, ...flatten(messages) };
  }

  has(path: string, locale = this.locale): boolean {
    return this.lookup(path, locale) !== undefined;
  }

  /** 取文案；缺 key 时逐级回退，最终返回 key 本身（并在控制台提示一次，便于补文案） */
  t(path: string, params?: MessageParams): string {
    const hit = this.lookup(path, this.locale) ?? this.lookup(path, this.fallbackLocale);
    if (hit === undefined) {
      // 「中文原文即键」的界面文案：默认语言的键本身就是可读文案，静默回退，不刷告警。
      // 命名空间键（header.undo / section.nav）仍会告警，避免真的漏配。
      const namespaced = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/.test(path);
      const looksLikeRawText = /[\u4e00-\u9fa5]/.test(path) || !path.includes('.');
      // 兜底键也要插值：`t('共 {count} 项', { count: 3 })` 不能把占位符漏到界面上
      if (looksLikeRawText && !namespaced) return interpolate(path, params);
      if (!this.missing.has(path)) {
        this.missing.add(path);
        console.warn(`[webpager] 缺少文案：${path}（${this.locale}）`);
      }
      return interpolate(path, params);
    }
    return interpolate(hit, params);
  }

  private readonly missing = new Set<string>();

  private lookup(path: string, locale: string): string | undefined {
    return this.bundles[locale]?.[path];
  }
}
