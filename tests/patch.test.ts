import { describe, expect, it } from 'vitest';
import { applyCommand, type Command } from '../src/editor/commands/patch';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';

function seeded() {
  const project = createEmptyProject();
  const heading = createElementNode('h1', { classList: ['text-2xl'], children: [createTextNode('标题')] });
  project.pages[0].root.children = [heading];
  return { project, pageId: project.pages[0].id, rootId: project.pages[0].root.id, heading };
}

describe('applyCommand / undo', () => {
  it('replace 正向套 after，撤销回到 before', () => {
    const { project, pageId, rootId, heading } = seeded();
    const replaced = { ...structuredClone(heading), children: [createTextNode('新标题')] };
    const command: Command = {
      id: 'c1',
      label: '改文本',
      patches: [{ op: 'replace', path: [rootId, heading.id], before: structuredClone(heading), after: replaced }]
    };
    const done = applyCommand(project, command, pageId);
    expect(done.project.pages[0].root.children?.[0]).toMatchObject({ id: heading.id });

    const undone = applyCommand(done.project, done.inverse, pageId);
    expect(undone.project.pages[0].root).toEqual(project.pages[0].root);
  });

  it('insert 与 remove 互为逆操作（undo(do(p)) 深比较相等）', () => {
    const { project, pageId, rootId } = seeded();
    const node = createElementNode('p', { children: [createTextNode('一段文字')] });
    const command: Command = {
      id: 'c2',
      label: '插入段落',
      patches: [{ op: 'insert', path: [rootId], index: 1, after: node }]
    };
    const done = applyCommand(project, command, pageId);
    expect(done.project.pages[0].root.children).toHaveLength(2);

    const undone = applyCommand(done.project, done.inverse, pageId);
    expect(undone.project.pages[0].root).toEqual(project.pages[0].root);
  });

  it('move 使用位置对，可逆', () => {
    const { project, pageId, rootId } = seeded();
    const second = createElementNode('p', { children: [createTextNode('第二段')] });
    project.pages[0].root.children!.push(second);

    const command: Command = {
      id: 'c3',
      label: '移动',
      patches: [
        {
          op: 'move',
          path: [rootId],
          before: { parentId: rootId, index: 1 },
          after: { parentId: rootId, index: 0 }
        }
      ]
    };
    const done = applyCommand(project, command, pageId);
    expect(done.project.pages[0].root.children?.[0].id).toBe(second.id);

    const undone = applyCommand(done.project, done.inverse, pageId);
    expect(undone.project.pages[0].root).toEqual(project.pages[0].root);
  });

  it('同列表下移：after.index 是就位后的真实下标（[A,B,C] 把 A 放到 B、C 之间落成 [B,A,C]）', () => {
    const { project, pageId, rootId } = seeded();
    const first = project.pages[0].root.children![0]!;
    const b = createElementNode('p', { children: [createTextNode('B')] });
    const c = createElementNode('p', { children: [createTextNode('C')] });
    project.pages[0].root.children!.push(b, c);

    const command: Command = {
      id: 'c4',
      label: '下移',
      patches: [{ op: 'move', path: [rootId], before: { parentId: rootId, index: 0 }, after: { parentId: rootId, index: 1 } }]
    };
    const done = applyCommand(project, command, pageId);
    expect(done.project.pages[0].root.children!.map((child) => child.id)).toEqual([b.id, first.id, c.id]);

    const undone = applyCommand(done.project, done.inverse, pageId);
    expect(undone.project.pages[0].root.children!.map((child) => child.id)).toEqual([first.id, b.id, c.id]);
  });
});
