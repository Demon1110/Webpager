/**
 * 设计令牌的**行为**（覆盖 / 读取 / 导出）。
 *
 * 「tokens.css ↔ TOKENS 表」的一致性不在用例里：本仓库的 vitest 没开 CSS 处理，
 * `?raw` 读到的是空串。那条规则由 `scripts/check-tokens.mjs` 在 `build:lib` 里守住。
 */
import { describe, expect, it } from 'vitest';
import { applyTheme, listTokens, readTheme, resetTheme, TOKENS, tokensToCss } from '../src/lib/theme';

describe('TOKENS 表', () => {
  it('变量名唯一、默认值非空、说明不为空', () => {
    const names = TOKENS.map((token) => token.name);
    expect(new Set(names).size).toBe(names.length);
    for (const token of TOKENS) {
      expect(token.name.startsWith('--wp-'), token.name).toBe(true);
      expect(token.value.trim().length, token.name).toBeGreaterThan(0);
      expect(token.description.length, token.name).toBeGreaterThan(3);
    }
  });

  it('分组覆盖了 token 的全部取值', () => {
    const groups = new Set(listTokens().map((token) => token.group));
    expect([...groups].sort()).toEqual(['color', 'font', 'layout', 'radius', 'space']);
    expect(listTokens('color').length).toBeGreaterThan(10);
  });
});

describe('applyTheme / resetTheme', () => {
  it('覆盖写到元素行内，未知令牌被忽略', () => {
    const host = document.createElement('div');
    document.body.append(host);
    applyTheme(host, { '--wp-primary': '#e11d48', '--wp-nope': 'red' });
    expect(host.style.getPropertyValue('--wp-primary')).toBe('#e11d48');
    expect(host.style.getPropertyValue('--wp-nope')).toBe('');

    resetTheme(host, ['--wp-primary']);
    expect(host.style.getPropertyValue('--wp-primary')).toBe('');
    host.remove();
  });

  it('readTheme 在没有样式表时返回空串而不是报错', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const theme = readTheme(host);
    expect(Object.keys(theme)).toHaveLength(TOKENS.length);
    host.remove();
  });

  it('tokensToCss 生成完整变量块，可只覆盖一项', () => {
    const cssText = tokensToCss({ '--wp-primary': '#000' });
    expect(cssText.startsWith(':root {')).toBe(true);
    expect(cssText).toContain('--wp-primary: #000;');
    expect(cssText).toContain('--wp-app-height: 100dvh;');
    expect(tokensToCss({}, '.theme-dark')).toContain('.theme-dark {');
  });
});