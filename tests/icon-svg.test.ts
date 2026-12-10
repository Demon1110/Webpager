/** `ensureIconSvg()`：裸 SVG 补类名与固有尺寸，填色图标单独放行 */
import { describe, expect, it } from 'vitest';
import { ensureIconSvg } from '../src/editor/util/iconSvg';

const BOX = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';

describe('ensureIconSvg', () => {
  it('补 wp-icon 类与 1em 尺寸（只有 viewBox 的 svg 会塌成 0×0）', () => {
    const out = ensureIconSvg(BOX);
    expect(out).toContain('class="wp-icon"');
    expect(out).toContain('width="1em"');
    expect(out).toContain('height="1em"');
  });

  it('已有 class 就合并，不覆盖也不重复', () => {
    const once = ensureIconSvg('<svg class="brand lg" viewBox="0 0 24 24"></svg>');
    expect(once).toContain('class="brand lg wp-icon"');
    expect(ensureIconSvg(once)).toBe(once);
  });

  it('自带 width/height 的不改尺寸', () => {
    const out = ensureIconSvg('<svg width="32" height="32" viewBox="0 0 24 24"></svg>');
    expect(out).not.toContain('width="1em"');
    expect(out).toContain('width="32"');
  });

  it('填色图标打 data-wp-fill，线性图标不打', () => {
    const filled = ensureIconSvg('<svg viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>');
    expect(filled).toContain('data-wp-fill="1"');
    const stroked = ensureIconSvg('<svg viewBox="0 0 24 24"><path stroke="currentColor" d="M0 0h24"/></svg>');
    expect(stroked).not.toContain('data-wp-fill');
  });

  it('不是 SVG 或空串原样返回', () => {
    expect(ensureIconSvg('  ')).toBe('');
    expect(ensureIconSvg('<b>文字</b>')).toBe('<b>文字</b>');
  });
});