/**
 * 内联样式落地（§5.4 口径的延伸）：`inlineStyle` 的声明并入 `.wp-page .wp-n-<id>` 覆盖类，
 * 不写元素 `style` 属性——保证"覆盖类 > utilities > 片段样式"的优先级恒定，导出 CSS 字节稳定。
 */

const PROP_PATTERN = /^(?:--[a-z0-9_-]+|-?[a-z][a-z0-9-]*)$/;
const VALUE_UNSAFE = /[;{}<>]|javascript:|expression\s*\(|-moz-binding/i;

/** 把属性表转成声明列表，顺序即写入顺序（`inlineStyle` 在意图之后写，同名属性以它为准） */
export function styleDeclsOf(inlineStyle?: Record<string, string>): string[] {
  if (!inlineStyle) return [];
  const out: string[] = [];
  for (const [rawProp, rawValue] of Object.entries(inlineStyle)) {
    const prop = rawProp.trim().toLowerCase();
    const value = (rawValue ?? '').trim();
    if (!prop || !value) continue;
    if (!PROP_PATTERN.test(prop)) continue;
    if (VALUE_UNSAFE.test(value)) continue;
    out.push(`${prop}: ${value};`);
  }
  return out;
}
