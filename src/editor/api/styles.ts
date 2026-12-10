/**
 * 页面样式集 / 全局样式集 API（对应 GrapesJS `CssComposer` 的一部分）。
 *
 * 规则只允许「安全选择器 + 白名单属性 + 合法值」，与工程导入的校验口径一致，
 * 防止插件把 `}`、`<` 或任意 CSS 注入导出的 `css/pages/*.css` / `css/site.css`。
 */
import type { StyleRule } from '../model/styleSheet';
import { isValidSelector, ruleIdOf } from '../model/styleSheet';
import { isKnownCssProp, isValidCssValue } from '../style/cssProps';
import type { RuleScope, StyleRuleInput, StylesApi } from './contracts';

export type { RuleScope, StyleRuleInput };

export interface StyleRuleHost {
  pageRules(): StyleRule[];
  globalRules(): StyleRule[];
  commit(label: string, next: { page?: StyleRule[]; global?: StyleRule[] }): void;
}

function cleanDecls(decls: Record<string, string>): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [prop, value] of Object.entries(decls)) {
    const key = prop.trim().toLowerCase();
    if (!isKnownCssProp(key)) return null;
    if (!isValidCssValue(key, value)) return null;
    out[key] = value;
  }
  return out;
}

export class StyleRuleManager implements StylesApi {
  constructor(private readonly host: StyleRuleHost) {}

  list(scope: RuleScope = 'page'): StyleRule[] {
    return structuredClone(scope === 'global' ? this.host.globalRules() : this.host.pageRules());
  }

  get(selector: string, scope: RuleScope = 'page'): StyleRule | null {
    return this.list(scope).find((rule) => rule.selector === selector) ?? null;
  }

  /** 新增或覆盖一条规则；选择器 / 属性 / 值不合法返回 false */
  set(input: StyleRuleInput, scope: RuleScope = 'page'): boolean {
    if (!isValidSelector(input.selector.trim())) return false;
    const decls = cleanDecls(input.decls);
    if (!decls) return false;
    const selector = input.selector.trim();
    const rule: StyleRule = { id: ruleIdOf(selector), selector, decls };
    const current = this.list(scope);
    const at = current.findIndex((item) => item.selector === selector);
    const next = at >= 0 ? current.map((item, index) => (index === at ? rule : item)) : [...current, rule];
    this.write(next, scope);
    return true;
  }

  remove(selector: string, scope: RuleScope = 'page'): boolean {
    const current = this.list(scope);
    const next = current.filter((rule) => rule.selector !== selector);
    if (next.length === current.length) return false;
    this.write(next, scope);
    return true;
  }

  clear(scope: RuleScope = 'page'): void {
    if (!this.list(scope).length) return;
    this.write([], scope);
  }

  private write(rules: StyleRule[], scope: RuleScope): void {
    this.host.commit(
      scope === 'global' ? '修改全局样式集' : '修改页面样式集',
      scope === 'global' ? { global: rules } : { page: rules }
    );
  }
}
