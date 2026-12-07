/**
 * 类名 token 编辑器（设计 §2.3 逃生舱）的纯逻辑：
 * 拆分、校验、去重、移除。DOM 与 patch 由 app 负责，这里只保证文本规则唯一。
 *
 * token 允许带变体前缀（`hover:` / `md:` / `dark:` / `group-hover:`），
 * 也允许任意值写法（`w-[calc(100%-2rem)]`），只挡明显会破坏 class 属性的字符。
 */

const FORBIDDEN = /[\s"'`<>=]/;

export interface TokenRejection {
  token: string;
  reason: string;
}

/** 键入即拆：逗号/分号也当分隔符，粘贴 `md:p-4, hover:bg-teal-600` 不会变成一个 token */
export function splitClassTokens(input: string): string[] {
  return input
    .split(/[\s,;]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

export function validateClassToken(token: string): string | null {
  if (!token) return '空 token';
  if (token.length > 80) return '超过 80 字符';
  if (FORBIDDEN.test(token)) return '含空白或引号/尖括号/等号';
  if (token.endsWith(':')) return '变体前缀后面没有工具类';
  if (token.startsWith(':')) return '不能以冒号开头';
  return null;
}

/** 合并到现有类名：去重、按输入顺序追加，非法 token 原样回报 */
export function mergeClassTokens(
  current: string[],
  input: string
): { tokens: string[]; added: string[]; rejected: TokenRejection[] } {
  const tokens = [...current];
  const added: string[] = [];
  const rejected: TokenRejection[] = [];
  for (const token of splitClassTokens(input)) {
    const reason = validateClassToken(token);
    if (reason) {
      rejected.push({ token, reason });
      continue;
    }
    if (tokens.includes(token)) continue;
    tokens.push(token);
    added.push(token);
  }
  return { tokens, added, rejected };
}

export function removeClassToken(current: string[], token: string): string[] {
  return current.filter((item) => item !== token);
}

/** 主题类 / 编辑器自带类：不经 Tailwind 运行时，但仍会生效 */
export function isThemeClass(token: string): boolean {
  return token.startsWith('wp-t-') || token === 'wp-theme-toggle' || token.startsWith('wp-');
}

export type TokenKind = 'tailwind' | 'theme' | 'unknown';

export function classifyToken(token: string, resolvable: (token: string) => boolean): TokenKind {
  if (isThemeClass(token)) return 'theme';
  return resolvable(token) ? 'tailwind' : 'unknown';
}
