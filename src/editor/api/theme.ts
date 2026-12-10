/**
 * 站点主题 API（对应 GrapesJS 的 Global Styles 一部分）。
 *
 * 主题对象仍是 `Project.theme`，写入走宿主的 `commitTheme`（进撤销栈 + 重算 `--wp-*` 变量）。
 * 这层给插件一个稳定的读写面：整棵读、按路径读写、切方案、套预设。
 */
import type { SiteTheme, ThemePreset } from '../model/theme';
import { THEME_PRESETS, applyPreset, getPreset, getThemeValue, matchPreset, setThemeValue } from '../model/theme';
import type { ThemeApi } from './contracts';

export interface ThemeHost {
  get(): SiteTheme;
  commit(mutate: (theme: SiteTheme) => SiteTheme): void;
  reset(): void;
}

export class ThemeManager implements ThemeApi {
  constructor(private readonly host: ThemeHost) {}

  /** 当前主题（深拷贝，改它不影响工程） */
  get(): SiteTheme {
    return structuredClone(this.host.get());
  }

  getValue(path: string): string {
    return getThemeValue(this.host.get(), path);
  }

  /** 按路径改一个值（`colors.primary` / `headings.h2.fontSize` / `scheme`） */
  set(path: string, value: string): boolean {
    const before = this.getValue(path);
    if (before === value) return false;
    this.host.commit((theme) => setThemeValue(theme, path, value));
    return true;
  }

  /** 一次改多个路径；任一失败时全部不写 */
  setMany(patch: Record<string, string>): boolean {
    let changed = false;
    this.host.commit((theme) => {
      let next = theme;
      for (const [path, value] of Object.entries(patch)) {
        if (getThemeValue(next, path) === value) continue;
        next = setThemeValue(next, path, value);
        changed = true;
      }
      return next;
    });
    return changed;
  }

  /** 浅色 / 深色 / 跟随系统 / 页面切换按钮 */
  setScheme(scheme: SiteTheme['scheme']): boolean {
    return this.set('scheme', scheme);
  }

  /** 回到内置默认主题（可撤销） */
  reset(): void {
    this.host.reset();
  }

  presets(): ThemePreset[] {
    return THEME_PRESETS.map((preset) => ({ ...preset }));
  }

  /** 套一个内置配色方案；id 不存在返回 false */
  applyPreset(id: string): boolean {
    const preset = getPreset(id);
    if (!preset) return false;
    this.host.commit((theme) => applyPreset(theme, preset));
    return true;
  }

  /** 当前主题命中的内置方案（没命中返回 null） */
  currentPreset(): ThemePreset | null {
    return matchPreset(this.host.get());
  }
}
