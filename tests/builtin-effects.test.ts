/** 内置副作用管线的行为契约：顺序、跳过、异常隔离 */
import { describe, expect, it, vi } from 'vitest';
import { registerBuiltinEffects, type BuiltinEffectsHost } from '../src/editor/core/builtinEffects';
import { EffectPipeline, type EffectContext } from '../src/editor/core/effects';
import type { Command } from '../src/editor/commands/patch';

function makeHost(): BuiltinEffectsHost & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    persist: () => calls.push('persist'),
    render: () => calls.push('render'),
    renderCanvas: () => calls.push('renderCanvas'),
    broadcastChange: () => calls.push('broadcast'),
    notifyHistoryButtons: () => calls.push('undoButtons'),
    notifyUndo: () => calls.push('undoNotify'),
    notifyNodeLifecycle: () => calls.push('lifecycle'),
    recordHistory: () => calls.push('history'),
    pushSync: () => calls.push('sync'),
    pushCrdt: () => calls.push('crdt')
  };
}

function ctx(patch: Partial<EffectContext> = {}): EffectContext {
  return { label: 'test', pageId: 'p1', patchCount: 1, granularity: 'full', silent: false, ...patch };
}

const command: Command = { id: 'c1', label: 'test', patches: [] };

describe('内置副作用管线', () => {
  it('无 commit 元数据时跳过 lifecycle/history/sync', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    registerBuiltinEffects(pipeline, host);
    pipeline.run(undefined, ctx());
    expect(host.calls).not.toContain('lifecycle');
    expect(host.calls).not.toContain('history');
    expect(host.calls).not.toContain('sync');
    expect(host.calls).toContain('persist');
  });

  it('有 commit 时七段副作用按 order 顺序执行', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    registerBuiltinEffects(pipeline, host);
    pipeline.run(undefined, ctx({ commit: { command, patches: [], inverse: null, remote: false } }));
    expect(host.calls).toEqual([
      'lifecycle',
      'history',
      'sync',
      'crdt',
      'persist',
      'render',
      'broadcast',
      'undoButtons',
      'undoNotify'
    ]);
  });

  it('silent 提交不进历史', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    registerBuiltinEffects(pipeline, host);
    pipeline.run(undefined, ctx({ silent: true, commit: { command, patches: [], inverse: null, remote: false } }));
    expect(host.calls).not.toContain('history');
    expect(host.calls).toContain('persist');
  });

  it('remote 提交不发回同步通道', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    registerBuiltinEffects(pipeline, host);
    pipeline.run(undefined, ctx({ commit: { command, patches: [], inverse: null, remote: true } }));
    expect(host.calls).not.toContain('sync');
    expect(host.calls).not.toContain('crdt');
  });

  it('granularity=none 不重绘但其它副作用照常', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    registerBuiltinEffects(pipeline, host);
    pipeline.run(undefined, ctx({ granularity: 'none' }));
    expect(host.calls).not.toContain('render');
    expect(host.calls).not.toContain('renderCanvas');
    expect(host.calls).toContain('broadcast');
  });

  it('granularity=canvas 只重绘画布', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    registerBuiltinEffects(pipeline, host);
    pipeline.run(undefined, ctx({ granularity: 'canvas' }));
    expect(host.calls).toContain('renderCanvas');
    expect(host.calls).not.toContain('render');
  });

  it('某个副作用抛错不影响其它副作用', () => {
    const pipeline = new EffectPipeline<unknown>({ onError: () => undefined });
    const host = makeHost();
    host.persist = vi.fn(() => {
      throw new Error('boom');
    });
    registerBuiltinEffects(pipeline, host);
    expect(() => pipeline.run(undefined, ctx())).not.toThrow();
    expect(host.calls).toContain('broadcast');
  });

  it('注销函数可移除单个副作用', () => {
    const pipeline = new EffectPipeline<unknown>();
    const host = makeHost();
    const offs = registerBuiltinEffects(pipeline, host);
    offs[0](); // 移除 lifecycle
    pipeline.run(undefined, ctx({ commit: { command, patches: [], inverse: null, remote: false } }));
    expect(host.calls).not.toContain('lifecycle');
    expect(host.calls).toContain('history');
  });
});
