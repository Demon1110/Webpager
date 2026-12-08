import { describe, expect, it } from 'vitest';
import { applyCommand, type Command, type Patch } from '../src/editor/commands/patch';
import { EffectPipeline, type EffectContext } from '../src/editor/core/effects';
import { HistoryStack, applyHistoryEntry, type HistoryEntry } from '../src/editor/core/history';
import { createElementNode, createEmptyProject, createTextNode, newNodeId } from '../src/editor/model/project';
import { DEFAULT_THEME } from '../src/editor/model/theme';
import type { Project } from '../src/editor/model/types';

/**
 * 内核两件事的可测版本：历史栈 + 副作用管线。
 * 抽出来的意义就在这——不用把整个编辑器（DOM、画布、插件）搭起来就能验证。
 */

function ctx(overrides: Partial<EffectContext> = {}): EffectContext {
  return { label: '测试', pageId: 'p1', patchCount: 1, granularity: 'full', silent: false, ...overrides };
}

function command(id: string, patches: Patch[], label = id): Command {
  return { id, label, patches };
}

/** 空工程根节点路径：`[]` 表示插到当前页根 */
function insertCommand(project: Project, tag: string): { command: Command; inverse: Command } {
  const pageId = project.pages[0].id;
  const node = createElementNode(tag, { children: [createTextNode(tag)] });
  const cmd = command(`c_${tag}`, [{ op: 'insert', path: [], index: 0, after: node }]);
  const result = applyCommand(project, cmd, pageId);
  return { command: cmd, inverse: result.inverse };
}

describe('HistoryStack', () => {
  it('记一步即可撤销；撤销的条目进重做栈，重做再挪回来', () => {
    const stack = new HistoryStack();
    expect(stack.canUndo).toBe(false);

    stack.record({ kind: 'theme', before: { ...DEFAULT_THEME }, after: { ...DEFAULT_THEME } });
    expect(stack.canUndo).toBe(true);
    expect(stack.undoDepth).toBe(1);

    const undone = stack.undo();
    expect(undone?.kind).toBe('theme');
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(true);

    expect(stack.redo()?.kind).toBe('theme');
    expect(stack.undoDepth).toBe(1);
    expect(stack.redoDepth).toBe(0);
  });

  it('产生新分支时清空重做栈', () => {
    const stack = new HistoryStack();
    stack.record({ kind: 'nav', before: [], after: [] });
    stack.undo();
    expect(stack.canRedo).toBe(true);

    stack.record({ kind: 'nav', before: [], after: [] });
    expect(stack.canRedo).toBe(false);
  });

  it('同 mergeKey / 同页 / 窗口内合并成一步：正序追加、逆序前插', () => {
    const stack = new HistoryStack();
    const first = command('c1', [{ op: 'remove', path: ['a'] }]);
    const firstInverse = command('i1', [{ op: 'insert', path: [], index: 0 }]);
    expect(stack.recordNodeCommand({ pageId: 'p1', command: first, inverse: firstInverse, mergeKey: 'css:n1', at: 1000 })).toBe(
      false
    );

    const second = command('c2', [{ op: 'remove', path: ['b'] }]);
    const secondInverse = command('i2', [{ op: 'insert', path: [], index: 1 }]);
    expect(stack.recordNodeCommand({ pageId: 'p1', command: second, inverse: secondInverse, mergeKey: 'css:n1', at: 1500 })).toBe(
      true
    );

    expect(stack.undoDepth).toBe(1);
    const merged = stack.undo();
    expect(merged?.kind).toBe('node');
    if (merged?.kind !== 'node') return;
    expect(merged.command.patches.map((patch) => patch.path)).toEqual([['a'], ['b']]);
    // 撤销顺序必须与逐步撤销一致：先还原后一次改动
    expect(merged.inverse.patches.map((patch) => patch.index)).toEqual([1, 0]);
  });

  it('换了 key / 超窗口 / 换页都不合并', () => {
    const stack = new HistoryStack();
    const base = { command: command('c1', []), inverse: command('i1', []) };
    stack.recordNodeCommand({ ...base, pageId: 'p1', mergeKey: 'css:n1', at: 1000 });

    expect(stack.recordNodeCommand({ ...base, pageId: 'p1', mergeKey: 'css:n2', at: 1100 })).toBe(false);
    expect(stack.recordNodeCommand({ ...base, pageId: 'p1', mergeKey: 'css:n1', at: 9000 })).toBe(false);
    expect(stack.recordNodeCommand({ ...base, pageId: 'p2', mergeKey: 'css:n1', at: 1100 })).toBe(false);
    expect(stack.undoDepth).toBe(4);
  });

  it('clear 同时清空两个栈', () => {
    const stack = new HistoryStack();
    stack.record({ kind: 'nav', before: [], after: [] });
    stack.undo();
    stack.clear();
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
  });
});

describe('EffectPipeline', () => {
  it('按 order 执行，与注册顺序无关', () => {
    const pipeline = new EffectPipeline<{}>();
    const seen: string[] = [];
    pipeline.use({ id: 'c', order: 30, run: () => seen.push('c') });
    pipeline.use({ id: 'a', order: 10, run: () => seen.push('a') });
    pipeline.use({ id: 'b', order: 20, run: () => seen.push('b') });

    pipeline.run({}, ctx());
    expect(seen).toEqual(['a', 'b', 'c']);
  });

  it('同 order 按注册先后执行', () => {
    const pipeline = new EffectPipeline<{}>();
    const seen: string[] = [];
    pipeline.use({ id: 'first', order: 10, run: () => seen.push('first') });
    pipeline.use({ id: 'second', order: 10, run: () => seen.push('second') });
    pipeline.run({}, ctx());
    expect(seen).toEqual(['first', 'second']);
  });

  it('单个 effect 抛错不中断其它，错误交给 onError', () => {
    const errors: string[] = [];
    const pipeline = new EffectPipeline<{}>({ onError: (message) => errors.push(message) });
    const seen: string[] = [];
    pipeline.use({ id: 'a', order: 10, run: () => seen.push('a') });
    pipeline.use({
      id: 'boom',
      order: 20,
      run: () => {
        throw new Error('坏了');
      }
    });
    pipeline.use({ id: 'z', order: 30, run: () => seen.push('z') });

    pipeline.run({}, ctx());
    expect(seen).toEqual(['a', 'z']);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('boom');
  });

  it('use 返回注销函数；同 id 注册会替换', () => {
    const pipeline = new EffectPipeline<{}>();
    const seen: string[] = [];
    const dispose = pipeline.use({ id: 'x', run: () => seen.push('v1') });
    pipeline.use({ id: 'x', run: () => seen.push('v2') });

    pipeline.run({}, ctx());
    expect(seen).toEqual(['v2']);

    dispose();
    expect(pipeline.ids()).toEqual(['x']); // 没删掉新注册的那个

    pipeline.use({ id: 'x', run: () => seen.push('v3') })();
    expect(pipeline.ids()).toEqual([]);
  });

  it('把上下文原样递给 effect（重绘粒度靠它决定）', () => {
    const pipeline = new EffectPipeline<{}>();
    let received: EffectContext | null = null;
    pipeline.use({ id: 'spy', run: (_editor, context) => (received = context) });
    pipeline.run({}, ctx({ label: '改字号', granularity: 'canvas', patchCount: 3, silent: true }));
    expect(received).toMatchObject({ label: '改字号', granularity: 'canvas', patchCount: 3, silent: true });
  });
});

describe('applyHistoryEntry', () => {
  it('节点条目：undo 撤掉插入、redo 再插回来', () => {
    const project = createEmptyProject('测试');
    const pageId = project.pages[0].id;
    const { command: cmd, inverse } = insertCommand(project, 'section');
    const applied = applyCommand(project, cmd, pageId);
    expect(applied.project.pages[0].root.children).toHaveLength(1);

    const entry: HistoryEntry = { kind: 'node', pageId, command: cmd, inverse };
    const undone = applyHistoryEntry(applied.project, entry, 'undo');
    expect(undone.pages[0].root.children).toHaveLength(0);

    const redone = applyHistoryEntry(undone, entry, 'redo');
    expect(redone.pages[0].root.children).toHaveLength(1);
  });

  it('导航条目：undo 回 before，redo 回 after', () => {
    const project = createEmptyProject('测试');
    const entry: HistoryEntry = {
      kind: 'nav',
      before: [],
      after: [{ id: newNodeId(), label: '首页', href: '/', children: [] }]
    };
    expect(applyHistoryEntry(project, entry, 'undo').nav).toHaveLength(0);
    expect(applyHistoryEntry(project, entry, 'redo').nav).toHaveLength(1);
  });

  it('主题条目：换回旧主题对象，且不与工程共享引用', () => {
    const project = createEmptyProject('测试');
    const before = { ...DEFAULT_THEME, scheme: 'light' as const };
    const after = { ...DEFAULT_THEME, scheme: 'dark' as const };
    const entry: HistoryEntry = { kind: 'theme', before, after };

    const undone = applyHistoryEntry(project, entry, 'undo');
    expect(undone.theme?.scheme).toBe('light');
    // 快照是深拷贝：改工程里的主题不会倒灌进历史条目
    expect(undone.theme).not.toBe(before);
    expect(applyHistoryEntry(undone, entry, 'redo').theme?.scheme).toBe('dark');
    expect(before.scheme).toBe('light');
  });

  it('页面条目：整段快照换回', () => {
    const project = createEmptyProject('测试');
    const before = structuredClone(project.pages);
    const entry: HistoryEntry = { kind: 'pages', before, after: [] };
    expect(applyHistoryEntry(project, entry, 'undo').pages).toHaveLength(1);
    expect(applyHistoryEntry(project, entry, 'redo').pages).toHaveLength(0);
  });
});