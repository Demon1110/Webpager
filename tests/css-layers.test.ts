/**
 * CSS 分层守卫（单测版）。
 *
 * 构建期有 `scripts/check-layers.mjs`，但那个只在 `build:lib` 时跑；这里用 Vite 的 `?raw`
 * 把分片读进来，让 `npm test` 也能立刻发现「层名写错 / 层外游离规则 / 语句重复」。
 * 不引 Node 内建模块（tsconfig 只带 `vite/client` 类型）。
 */
import { describe, expect, it } from 'vitest';
import { preflightLayer } from '../src/editor/styles/base';

/** `{ '../src/editor/styles/base.css': 源码 }` */
const RAW = import.meta.glob('../src/editor/styles/*.css', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

const read = (file: string): string => {
  const hit = Object.entries(RAW).find(([path]) => path.endsWith(`/styles/${file}`));
  if (!hit) throw new Error(`没读到 styles/${file}`);
  return hit[1];
};

const PART_FILES = Object.keys(RAW)
  .map((path) => path.split('/').pop()!)
  .filter((file) => !['editor.css', 'host.css', 'scrollbars.css'].includes(file));

/** 注释里的 `@layer` / `@import` 字样会骗过正则，先剥掉 */
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** 与 scripts/check-layers.mjs 的 CANON 同源：故意在这里再写一遍，两边不一致就红 */
const CANON = [
  'wp.preflight',
  'wp.tokens',
  'wp.base',
  'wp.rail',
  'wp.modal',
  'wp.canvas',
  'wp.inspector',
  'wp.drawer',
  'wp.floatbar',
  'wp.style-panel',
  'wp.feedback',
  'wp.pages',
  'wp.mode'
];

describe('CSS 分层', () => {
  it('索引里的层顺序语句与 CANON 完全一致，且排在所有 @import 之前', () => {
    const index = stripComments(read('editor.css'));
    const statement = /@layer\s+([\w.,\s-]+);/.exec(index);
    expect(statement, 'editor.css 缺少层顺序语句').toBeTruthy();
    expect(statement![1].split(',').map((part) => part.trim())).toEqual(CANON);
    expect(index.indexOf('@layer')).toBeLessThan(index.indexOf('@import'));
  });

  it('索引里没有任何规则（规则全部在分片里）', () => {
    const rest = stripComments(read('editor.css'))
      .replace(/@layer[^;]+;/g, '')
      .replace(/@import[^;]+;/g, '');
    expect(rest.trim()).toBe('');
  });

  it('每个分片一个同名层，且不带自己的层顺序语句', () => {
    expect(PART_FILES).toHaveLength(CANON.length - 1); // preflight 是运行时生成的，没有文件
    for (const file of PART_FILES) {
      const css = stripComments(read(file));
      const layers = [...css.matchAll(/@layer\s+([\w.-]+)\s*\{/g)].map((m) => m[1]);
      expect(layers, `${file} 应只声明一个层块`).toEqual([`wp.${file.replace('.css', '')}`]);
      expect(/@layer\s+[\w.-]+(\s*,\s*[\w.-]+)+\s*;/.test(css), `${file} 带了层顺序语句`).toBe(false);
    }
  });

  it('没有层外的游离规则（那等于偷偷把自己的优先级抬到所有层之上）', () => {
    for (const file of PART_FILES) {
      const css = stripComments(read(file));
      const open = css.indexOf('{');
      const close = css.lastIndexOf('}');
      expect(open, `${file} 没有层块`).toBeGreaterThan(-1);
      expect(css.slice(0, open)).toMatch(/@layer\s+[\w.-]+\s*$/);
      expect(css.slice(close + 1).trim(), `${file} 层块之后还有规则`).toBe('');
    }
  });

  it('编辑器注入的 preflight 包在 wp.preflight 层里（无层会反压所有分层规则）', () => {
    const css = 'button { background: transparent; }';
    const wrapped = preflightLayer(css);
    expect(wrapped.startsWith('@layer wp.preflight {')).toBe(true);
    expect(wrapped).toContain(css);
    expect(wrapped.trimEnd().endsWith('}')).toBe(true);
  });
});