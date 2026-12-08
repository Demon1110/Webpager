/**
 * 样式规则化（对应 GrapesJS `css_composer` 的 CssRule + CssComposer）。
 *
 * v1 的样式唯一真源是"每个节点一段内联声明"（`node.inlineStyle`），落到覆盖类
 * `.wp-n-<id>` 里。规则化之后多一层：
 *
 * - 一条 `StyleRule` = `{ id, selector, decls }`，可以选任意节点（`.wp-n-<id>`）、
 *   也可以选类名 / 元素 / 属性，写的是真正的 CSS 规则；
 * - **页面自定义样式集**（`Page.styles`）只对当前页生效，导出成独立 css 文件、只挂那一页；
 * - **全局样式集**（`Project.globalStyles`）跨页共享，导出并进 `css/site.css`；
 * - 老工程不迁移：没有规则时仍读 `inlineStyle`，有规则时规则优先（同属性）。
 *
 * 选择器只校验"能不能安全拼进样式表"，不做 CSS 语法全量解析——够用且不会误杀。
 */
import { isKnownCssProp, isValidCssValue } from '../style/cssProps';

/**
 * 覆盖类名：`.wp-n-<nodeId>`。
 * 命名属于模型（节点的稳定标识），渲染只是消费它——放在 model 里，
 * 才不会出现 `model → render` 的反向依赖。
 */
export const overrideClassOf = (id: string): string => `wp-n-${id}`;

export interface StyleRule {
  id: string;
  /** 选择器，例如 `.wp-n-n_abc123` / `.hero` / `section > h1` */
  selector: string;
  /** `{ 'color': '#111' }`，值不带 `!important` 以外的修饰 */
  decls: Record<string, string>;
}

export interface StyleRuleStore {
  global: StyleRule[];
  pages: Record<string, StyleRule[]>;
}

const SELECTOR_RE = /^[a-zA-Z0-9_.#:\[\]="'*>+~()\s-]+$/;

/** 选择器合法性：只允许常规选择器字符，禁止花括号 / 分号 / `<`（子选择器 `>` 放行） */
export function isValidSelector(selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed || trimmed.length > 200) return false;
  if (/[{};<]/.test(trimmed) || /[\u0000-\u001f]/.test(trimmed)) return false;
  if (trimmed.startsWith('@')) return false;
  return SELECTOR_RE.test(trimmed);
}

/** 一条 rule 的 id：选择器 + 稳定哈希，便于同选择器只留一条 */
export function ruleIdOf(selector: string): string {
  let hash = 2166136261;
  for (let index = 0; index < selector.length; index += 1) {
    hash ^= selector.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `r_${(hash >>> 0).toString(16)}`;
}

/** 节点选择器：与覆盖类同一个命名（`.wp-n-<nodeId>`） */
export function nodeSelectorOf(nodeId: string): string {
  return `.${overrideClassOf(nodeId)}`;
}

/** 从节点选择器反推 nodeId（不是节点选择器返回 null） */
export function nodeIdOfSelector(selector: string): string | null {
  const match = /^\.wp-n-(n_[a-z0-9]+)$/i.exec(selector.trim());
  return match ? match[1] : null;
}

/** `prop: value;` 文本 → decls；非法属性 / 值直接抛错，交给面板提示 */
export function parseDecls(text: string): Record<string, string> {
  const decls: Record<string, string> = {};
  for (const chunk of text.split(/[;\n]/)) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const index = trimmed.indexOf(':');
    if (index < 0) throw new Error(`缺少冒号：${trimmed}`);
    const prop = trimmed.slice(0, index).trim().toLowerCase();
    const value = trimmed.slice(index + 1).trim();
    if (!isKnownCssProp(prop)) throw new Error(`属性不在白名单：${prop}`);
    if (!isValidCssValue(prop, value)) throw new Error(`「${value}」不是 ${prop} 的合法值`);
    decls[prop] = value;
  }
  return decls;
}

export function declsToText(decls: Record<string, string>): string {
  return Object.entries(decls)
    .map(([prop, value]) => `${prop}: ${value};`)
    .join('\n');
}

/** 单条规则 → CSS 文本；空规则返回空串 */
export function ruleToCss(rule: StyleRule): string {
  const entries = Object.entries(rule.decls);
  if (!entries.length) return '';
  const body = entries.map(([prop, value]) => `  ${prop}: ${value};`).join('\n');
  return `${rule.selector.trim()} {\n${body}\n}`;
}

/** 规则集合 → CSS 文本（按选择器排序，保证导出的字节稳定） */
export function rulesToCss(rules: StyleRule[] | undefined): string {
  if (!rules?.length) return '';
  return [...rules]
    .sort((left, right) => left.selector.localeCompare(right.selector))
    .map(ruleToCss)
    .filter(Boolean)
    .join('\n');
}

/** 找到选择器对应的规则（同选择器只保留一条） */
export function findRule(rules: StyleRule[] | undefined, selector: string): StyleRule | null {
  if (!rules) return null;
  return rules.find((rule) => rule.selector.trim() === selector.trim()) ?? null;
}

/** 写一条声明到规则里（没有规则就建），返回修改后的规则数组（不可变风格，便于 patch） */
export function setDecl(
  rules: StyleRule[] | undefined,
  selector: string,
  prop: string,
  value: string | null
): StyleRule[] {
  const list = [...(rules ?? [])];
  const index = list.findIndex((rule) => rule.selector.trim() === selector.trim());
  const existing: StyleRule = index >= 0 ? { ...list[index], decls: { ...list[index].decls } } : {
    id: ruleIdOf(selector.trim()),
    selector: selector.trim(),
    decls: {}
  };
  if (value === null) delete existing.decls[prop];
  else existing.decls[prop] = value;
  if (Object.keys(existing.decls).length === 0) {
    if (index >= 0) list.splice(index, 1);
    return list;
  }
  if (index >= 0) list[index] = existing;
  else list.push(existing);
  return list;
}

/** 删除一条规则 */
export function removeRule(rules: StyleRule[] | undefined, selector: string): StyleRule[] {
  return (rules ?? []).filter((rule) => rule.selector.trim() !== selector.trim());
}

/** 读某节点在当前页 / 全局规则里的声明（页面优先）；无规则返回 null */
export function nodeRuleDecls(
  pageRules: StyleRule[] | undefined,
  globalRules: StyleRule[] | undefined,
  nodeId: string
): Record<string, string> | null {
  const selector = nodeSelectorOf(nodeId);
  const page = findRule(pageRules, selector)?.decls ?? {};
  const global = findRule(globalRules, selector)?.decls ?? {};
  const merged = { ...global, ...page };
  return Object.keys(merged).length ? merged : null;
}

/** 节点规则里读一个属性值（页面优先 → 全局 → null） */
export function ruleValueOf(
  pageRules: StyleRule[] | undefined,
  globalRules: StyleRule[] | undefined,
  nodeId: string,
  prop: string
): string | null {
  return nodeRuleDecls(pageRules, globalRules, nodeId)?.[prop] ?? null;
}

/** 收集规则里指向节点的声明，铺成 `nodeId -> decls[]`，供渲染与导出复用 */
export function nodeRuleDeclMap(pageRules: StyleRule[] | undefined, globalRules: StyleRule[] | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const apply = (rules: StyleRule[] | undefined) => {
    for (const rule of rules ?? []) {
      const nodeId = nodeIdOfSelector(rule.selector);
      if (!nodeId) continue;
      const decls = Object.entries(rule.decls).map(([prop, value]) => `${prop}: ${value};`);
      if (!decls.length) continue;
      out.set(nodeId, [...(out.get(nodeId) ?? []), ...decls]);
    }
  };
  apply(globalRules);
  apply(pageRules);
  return out;
}

/** 非节点选择器（`.hero` / `section > h1`）的规则文本，导出与画布注入共用 */
export function genericRulesCss(pageRules: StyleRule[] | undefined): string {
  return rulesToCss((pageRules ?? []).filter((rule) => !nodeIdOfSelector(rule.selector)));
}
