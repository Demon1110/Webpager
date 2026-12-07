import { describe, expect, it } from 'vitest';
import { groupKey, parseUtilityClass, replaceGroupToken } from '../src/editor/tailwind/parseUtilityClass';

describe('parseUtilityClass', () => {
  it('拆分 variants / utility / value', () => {
    const token = parseUtilityClass('md:hover:p-4')!;
    expect(token.variants).toEqual(['md', 'hover']);
    expect(token.utility).toBe('p');
    expect(token.value).toBe('4');
    expect(token.arbitrary).toBe(false);
  });

  it('方位后缀整体进 utility，value 为空', () => {
    const token = parseUtilityClass('rounded-t')!;
    expect(token.utility).toBe('rounded-t');
    expect(token.value).toBe('');
  });

  it('rounded-tl 优先匹配最长族名', () => {
    expect(parseUtilityClass('rounded-tl')!.utility).toBe('rounded-tl');
  });

  it('任意值语法标记 arbitrary', () => {
    const token = parseUtilityClass('p-[13px]')!;
    expect(token.utility).toBe('p');
    expect(token.value).toBe('13px');
    expect(token.arbitrary).toBe(true);
  });

  it('颜色族被识别但不属于意图族', () => {
    const token = parseUtilityClass('bg-red-500')!;
    expect(token.isColorGroup).toBe(true);
    expect(token.isIntentGroup).toBe(false);
  });

  it('同 utility 同 variants 组键一致', () => {
    expect(groupKey(parseUtilityClass('md:p-4')!)).toBe(groupKey(parseUtilityClass('md:p-8')!));
  });
});

describe('replaceGroupToken', () => {
  it('整组替换且保留 variants', () => {
    const next = replaceGroupToken(['md:p-4', 'text-red-500'], 'p', '8');
    expect(next).toContain('md:p-8');
    expect(next).toContain('text-red-500');
    expect(next.filter((c) => c.endsWith(':p-4')).length).toBe(0);
  });

  it('未命中同族时追加', () => {
    expect(replaceGroupToken(['flex'], 'gap', '4')).toEqual(['flex', 'gap-4']);
  });
});
