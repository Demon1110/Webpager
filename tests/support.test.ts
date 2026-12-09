/**
 * 环境能力探测（`isSupported` / `assertSupported`）。
 *
 * 重点是 **SSR 场景**：服务端没有 `document`，宿主应当在 `onMounted` / `useEffect` 里再挂载；
 * 这里模拟「缺某个 API」看探测是否给得出结论、错误信息是否可照做。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor } from '../src/lib/createEditor';
import { assertSupported, getSupportReport, isSupported } from '../src/lib/support';

function removeGlobal(name: keyof typeof globalThis): () => void {
  const had = name in globalThis;
  const original = (globalThis as Record<string, unknown>)[name as string];
  delete (globalThis as Record<string, unknown>)[name as string];
  return () => {
    if (had) (globalThis as Record<string, unknown>)[name as string] = original;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isSupported', () => {
  it('jsdom 里判定为可用', () => {
    expect(isSupported()).toBe(true);
    expect(getSupportReport()).toEqual({ ok: true, missing: [] });
  });

  it('缺 structuredClone 时报告出来，错误信息里带修法', () => {
    const restore = removeGlobal('structuredClone');
    try {
      const report = getSupportReport();
      expect(report.ok).toBe(false);
      expect(report.missing).toContain('structuredClone');
      expect(() => assertSupported()).toThrow(/structuredClone.*Node 17/s);
    } finally {
      restore();
    }
  });

  it('createEditor 在不满足条件时先抛错，而不是崩在 querySelector 上', () => {
    const restore = removeGlobal('CSS');
    const host = document.createElement('div');
    document.body.append(host);
    try {
      expect(() => createEditor(host)).toThrow(/CSS\.escape/);
    } finally {
      restore();
      host.remove();
    }
  });

  it('缺 PointerEvent 也算不支持（拖拽依赖它）', () => {
    const restore = removeGlobal('PointerEvent');
    try {
      expect(getSupportReport().missing).toContain('PointerEvent');
    } finally {
      restore();
    }
  });
});