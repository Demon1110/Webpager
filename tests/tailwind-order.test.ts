import { describe, expect, it } from 'vitest';
import { buildBaseCss } from '../src/editor/styles/base';
import { generateUtilityCss } from '../src/editor/tailwind/runtime';

/**
 * 产物 CSS 的两条硬约束——都是「画布看着对、导出是另一套」的静默 bug：
 *
 * 1. 变体规则必须排在后。`sm:text-4xl text-3xl` 同时命中时两者特异性相同，谁后写谁赢；
 *    以前按类名排序，`sm:…` 恰好排在 `text-3xl` 前面，导出停在 30px（Tailblocks 的 h1 就中招）。
 * 2. 表单控件要继承字体。base.css 只给 body 设 font-family，`button` 会回落成 Arial，
 *    文案宽度差几个像素，父容器跟着变窄。
 */
describe('产物 CSS 顺序', () => {
  it('断点规则排在基础规则之后', () => {
    const css = generateUtilityCss(['sm:text-4xl', 'text-3xl', 'md:flex-row', 'flex']);
    expect(css.indexOf('.text-3xl')).toBeLessThan(css.indexOf('sm\\:text-4xl'));
    expect(css.indexOf('.flex ')).toBeLessThan(css.indexOf('md\\:flex-row'));
  });

  it('同一变体内按档位递进，字节稳定', () => {
    const css = generateUtilityCss(['xl:p-8', 'sm:p-2', 'md:p-4', 'lg:p-6']);
    const order = ['sm\\:p-2', 'md\\:p-4', 'lg\\:p-6', 'xl\\:p-8'].map((name) => css.indexOf(name));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(generateUtilityCss(['md:p-4', 'sm:p-2'])).toBe(generateUtilityCss(['sm:p-2', 'md:p-4']));
  });

  it('base.css 让表单控件继承字体', () => {
    expect(buildBaseCss()).toContain('button, input, select, textarea { font: inherit;');
  });
});