/** 字符串/颜色小工具（控件层与外壳共用，避免两处各写一份转义） */

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export const escapeAttr = escapeHtml;

export function cssEscape(value: string): string {
  return value.replace(/([^\w-])/g, '\\$1');
}

/** 取色器只认 #rrggbb；非 hex 值（rgba/变量）退化成白色，不覆盖原输入框 */
export function hexColorOf(value: string): string {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [r, g, b] = trimmed.slice(1).split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return '#ffffff';
}
