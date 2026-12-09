/**
 * 类名补全候选：不测具体文案，只锁行为契约——
 * 前缀匹配、十条上限、变体透传、出口都能生成规则。
 */
import { describe, expect, it } from 'vitest';
import { ruleForClass } from '../src/editor/tailwind/runtime';
import { suggestClasses } from '../src/editor/tailwind/suggest';

describe('suggestClasses', () => {
  it('前缀匹配：敲完整的类名，它自己排第一', () => {
    expect(suggestClasses('p-4')[0].value).toBe('p-4');
    expect(suggestClasses('items-c')[0].value).toBe('items-center');
  });

  it('最多十条', () => {
    for (const prefix of ['p', 'bg-', 'text-', 'm', 'md:', 'grid-']) {
      expect(suggestClasses(prefix).length).toBeLessThanOrEqual(10);
    }
  });

  it('颜色按前缀展开到色板', () => {
    const values = suggestClasses('bg-red').map((item) => item.value);
    expect(values).toContain('bg-red-500');
    expect(values.every((value) => value.startsWith('bg-red'))).toBe(true);
  });

  it('变体前缀透传：md:p 给的是 md:p-*', () => {
    const values = suggestClasses('md:p-').map((item) => item.value);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => value.startsWith('md:p-'))).toBe(true);
    expect(values).toContain('md:p-4');
  });

  it('只写了变体时，给该变体下的常用类名', () => {
    const values = suggestClasses('md:').map((item) => item.value);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((value) => value.startsWith('md:'))).toBe(true);
  });

  it('变体自身也能补全（m → m-* 之前先看到工具类，md: 排后面不抢占）', () => {
    const values = suggestClasses('m').map((item) => item.value);
    expect(values.some((value) => value.startsWith('m') && !value.endsWith(':'))).toBe(true);
    expect(values).toContain('md:');
  });

  it('已有的类名不再提示', () => {
    const values = suggestClasses('p-4', 10, ['p-4']).map((item) => item.value);
    expect(values).not.toContain('p-4');
  });

  it('提示出来的都能生成规则（和运行时同一个判定）', () => {
    for (const prefix of ['p', 'bg-b', 'rounded', 'grid-c', 'md:f', 'hover:t', 'col-s', 'shadow', 'print']) {
      for (const item of suggestClasses(prefix)) {
        // 以冒号结尾的是「变体前缀」，本来就是半截，等用户接着敲工具类
        if (item.value.endsWith(':')) continue;
        expect(ruleForClass(item.value, 'export'), `${item.value} 应当能生成规则`).not.toBeNull();
      }
    }
  });

  it('任意值写法不猜（括号里的冒号会把变体拆错）', () => {
    expect(suggestClasses('w-[calc(100%-2rem)]')).toEqual([]);
    expect(suggestClasses('')).toEqual([]);
  });
});