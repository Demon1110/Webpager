/**
 * 协作撤销语义的两条硬性质：
 *
 * 1. **撤销要广播**：本地撤销原来只改自己的工程，协作者看不到，且内核与工程会分叉；
 * 2. **不覆盖别人后做的改动**：撤销的是「我这一步」，如果目标节点在我提交之后被别人改过，
 *    这条 patch 直接跳过（宁可少撤一条，也不把对方的活撤掉），跳过的条数交给调用方提示。
 *
 * 顺带覆盖「只撤我的」：命令栈本来只记本地命令，别人没提交过的历史我根本无从撤起。
 */
import { describe, expect, it } from 'vitest';
import { CrdtSync, createLocalCrdtTransport } from '../src/editor/collab/bridge';
import type { HistoryEntry } from '../src/editor/core/history';
import type { Command } from '../src/editor/commands/patch';
import { createElementNode, createEmptyProject, createTextNode, pathOf } from '../src/editor/model/project';
import type { Node, Project } from '../src/editor/model/types';

function base(): { project: Project; pageId: string; textId: string; headingId: string } {
  const project = createEmptyProject('撤销测试');
  const heading = createElementNode('h2');
  const text = createTextNode('原标题');
  heading.children = [text];
  project.pages[0].root.children = [heading];
  return { project, pageId: project.pages[0].id, textId: text.id, headingId: heading.id };
}

function findNode(node: Node, id: string): Node | null {
  if (node.id === id) return node;
  if (node.kind === 'text') return null;
  for (const child of [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()]) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

/** 一条「把文本节点改成 next」的命令 + 它的逆命令 */
function editText(project: Project, pageId: string, textId: string, next: string, id: string): { command: Command; inverse: Command } {
  const page = project.pages.find((entry) => entry.id === pageId)!;
  const before = findNode(page.root, textId)!;
  const after = { ...(before as Node & { text: string }), text: next };
  const path = pathOf(page.root, textId)!;
  const command: Command = { id, label: '改文字', patches: [{ op: 'replace', path, before, after }] };
  const inverse: Command = { id: `${id}-inv`, label: '改文字', patches: [{ op: 'replace', path, before: after, after: before }] };
  return { command, inverse };
}

function entryOf(pageId: string, command: Command, inverse: Command): HistoryEntry {
  return { kind: 'node', pageId, command, inverse };
}

function pair(project: Project): { a: CrdtSync; b: CrdtSync; bus: ReturnType<typeof createLocalCrdtTransport> } {
  const bus = createLocalCrdtTransport();
  const a = new CrdtSync({
    selfId: 'alice',
    project: structuredClone(project),
    transport: bus,
    apply: () => {}
  });
  const b = new CrdtSync({
    selfId: 'bob',
    project: structuredClone(project),
    transport: bus,
    apply: () => {}
  });
  a.start();
  b.start();
  return { a, b, bus };
}

describe('协作撤销', () => {
  it('撤销也广播：对方看到文字跟我一起回退', () => {
    const { project, pageId, textId } = base();
    const { a, b } = pair(project);
    const { command, inverse } = editText(project, pageId, textId, '新标题', 'c1');
    a.pushCommand(command, pageId);
    expect(b.doc.textOf(textId)).toBe('新标题');

    const result = a.broadcastHistoryEntry(entryOf(pageId, command, inverse), 'undo');
    expect(result).toEqual({ pushed: 1, skipped: 0 });
    expect(a.doc.textOf(textId)).toBe('原标题');
    expect(b.doc.textOf(textId)).toBe('原标题');
  });

  it('重做同样广播：对方看到文字又变回去', () => {
    const { project, pageId, textId } = base();
    const { a, b } = pair(project);
    const { command, inverse } = editText(project, pageId, textId, '新标题', 'c1');
    a.pushCommand(command, pageId);
    a.broadcastHistoryEntry(entryOf(pageId, command, inverse), 'undo');
    a.broadcastHistoryEntry(entryOf(pageId, command, inverse), 'redo');
    expect(b.doc.textOf(textId)).toBe('新标题');
  });

  it('别人在我之后改了同一节点：这句撤销跳过，对方的内容不动', () => {
    const { project, pageId, textId } = base();
    const { a, b } = pair(project);
    const mine = editText(project, pageId, textId, '我的标题', 'c-alice');
    a.pushCommand(mine.command, pageId);
    // bob 在收到我的改动之后，接着改同一段文字
    const theirs = editText(structuredClone(project), pageId, textId, '别人的标题', 'c-bob');
    b.pushCommand(theirs.command, pageId);
    expect(a.doc.textOf(textId)).toBe('别人的标题');

    const result = a.broadcastHistoryEntry(entryOf(pageId, mine.command, mine.inverse), 'undo');
    expect(result).toEqual({ pushed: 0, skipped: 1 });
    // 我的撤销没有把对方的改动撤回去
    expect(a.doc.textOf(textId)).toBe('别人的标题');
    expect(b.doc.textOf(textId)).toBe('别人的标题');
  });

  it('只有别人没碰过的节点才撤销，同一命令里逐条判断', () => {
    const { project, pageId, textId, headingId } = base();
    const { a, b } = pair(project);
    const page = project.pages.find((entry) => entry.id === pageId)!;
    const headingPath = pathOf(page.root, headingId)!;
    const textNode = findNode(page.root, textId)! as Node & { text: string };
    const heading = findNode(page.root, headingId)! as Node & { classList: string[] };
    const textPath = pathOf(page.root, textId)!;
    const textAfter = { ...textNode, text: '标题 A' } as Node;
    const headingAfter = { ...heading, classList: ['lead'] } as Node;
    const command: Command = {
      id: 'mixed',
      label: '改标题与类名',
      patches: [
        { op: 'replace', path: textPath, before: textNode, after: textAfter },
        { op: 'replace', path: headingPath, before: heading, after: headingAfter }
      ]
    };
    // 逆命令：按相反顺序把每个 patch 反向写回
    const inverse: Command = {
      id: 'mixed-inv',
      label: '改标题与类名',
      patches: [
        { op: 'replace', path: headingPath, before: headingAfter, after: heading },
        { op: 'replace', path: textPath, before: textAfter, after: textNode }
      ]
    };
    a.pushCommand(command, pageId);

    // bob 只改文字节点（类名节点没碰）
    const theirs = editText(structuredClone(project), pageId, textId, '别人的标题', 'c-bob');
    b.pushCommand(theirs.command, pageId);

    const result = a.broadcastHistoryEntry(entryOf(pageId, command, inverse), 'undo');
    expect(result).toEqual({ pushed: 1, skipped: 1 });
    // 文字仍是对方的；类名回到撤销前的状态
    expect(a.doc.textOf(textId)).toBe('别人的标题');
    expect(a.doc.fieldsOf(headingId).classList ?? []).toEqual([]);
  });
});