/**
 * 翻译层（`Patch → CrdtOp`）的验收：**用真实的 `applyCommand` 产出 patch**，不手搓结构。
 *
 * 关心的是三件事：
 * 1. 一条 insert 命令落到内核后，还原出来的树与 `applyCommand` 直接算出的树一致（翻译没走样）；
 * 2. 两端**同时**插入不同位置、再互换操作，结果一致且两条都在（这是原 patch 栈做不到的）；
 * 3. 并发「一端改文字、一端删节点」，按 LWW 收敛，不会出现「一端留着、一端没了」的分裂。
 */
import { describe, expect, it } from 'vitest';
import { CollabDoc } from '../src/editor/collab/doc';
import { opsFromCommand } from '../src/editor/collab/patchOps';
import { projectFromDoc, seedDocFromProject } from '../src/editor/collab/projectSync';
import { applyCommand, type Command } from '../src/editor/commands/patch';
import {
    createElementNode,
    createEmptyProject,
    createTextNode,
    pathOf
} from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

function base(): { project: Project; pageId: string; headingId: string; rootId: string } {
  const project = createEmptyProject('并发测试');
  const heading = createElementNode('h2');
  heading.children = [createTextNode('原标题')];
  const body = createElementNode('p');
  body.children = [createTextNode('正文')];
  project.pages[0].root.children = [heading, body];
  return {
    project,
    pageId: project.pages[0].id,
    headingId: heading.id,
    rootId: project.pages[0].root.id
  };
}

function insertCommand(project: Project, pageId: string, rootId: string, index: number, tag: string): Command {
  const node = createElementNode(tag);
  node.children = [createTextNode(`${tag} 文本`)];
  const page = project.pages.find((entry) => entry.id === pageId)!;
  const path = pathOf(page.root, rootId)!;
  return {
    id: `cmd-${tag}-${index}`,
    label: `插入 ${tag}`,
    patches: [{ op: 'insert', path, index, after: node }]
  };
}

describe('Patch → CRDT 翻译', () => {
  it('单端插入：内核还原的树与 applyCommand 的结果一致', () => {
    const { project, pageId, rootId } = base();
    const command = insertCommand(project, pageId, rootId, 1, 'section');
    const expected = applyCommand(project, command, pageId);

    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    opsFromCommand(doc, project, pageId, command);
    const merged = projectFromDoc(doc);

    expect(merged.pages[0].root).toEqual(expected.project.pages[0].root);
  });

  it('两端同时在不同位置插入：互换操作后两边都保留，且顺序一致', () => {
    const { project, pageId, rootId, headingId } = base();

    const docA = new CollabDoc('a');
    const docB = new CollabDoc('b');
    seedDocFromProject(docA, project);
    seedDocFromProject(docB, project);

    // A 在最前面插一个 nav，B 在最后面插一个 footer（都在各自的本地副本上算 patch）
    const commandA = insertCommand(project, pageId, rootId, 0, 'nav');
    const commandB = insertCommand(project, pageId, rootId, 2, 'footer');

    const opsA = opsFromCommand(docA, project, pageId, commandA);
    const opsB = opsFromCommand(docB, project, pageId, commandB);

    // 交换（A 收到 B 的、B 收到 A 的），再用相反顺序各收一遍（模拟乱序重投）
    docA.applyAll(opsB);
    docB.applyAll(opsA);
    docA.applyAll(opsA);
    docB.applyAll(opsB);

    const mergedA = projectFromDoc(docA);
    const mergedB = projectFromDoc(docB);
    expect(JSON.stringify(mergedA)).toBe(JSON.stringify(mergedB));

    const children = mergedA.pages[0].root.children!;
    expect(children).toHaveLength(4);
    expect(children[1].id).toBe(headingId); // 原有节点的相对顺序不变
    expect(children.map((node) => (node.kind === 'element' ? node.tag : '#text'))).toEqual([
      'nav',
      'h2',
      'p',
      'footer'
    ]);
  });

  it('并发「改文字」与「删节点」：按 LWW 收敛，两端结论相同', () => {
    const { project, headingId } = base();

    const docA = new CollabDoc('a');
    const docB = new CollabDoc('b');
    seedDocFromProject(docA, project);
    seedDocFromProject(docB, project);

    // A：改文字（走内核字段写，等价于 replace patch 里的 text 字段）
    const editOp = docA.putNode(headingId, { fields: { text: '改过的标题' } });
    // B：删整个标题
    const deleteOp = docB.deleteNode(headingId);

    docA.apply(deleteOp);
    docB.apply(editOp);

    expect(JSON.stringify(projectFromDoc(docA))).toBe(JSON.stringify(projectFromDoc(docB)));
    // 两端对「谁赢」的结论必须一致：这里 B 的 replica id 更大，删胜
    expect(docA.isAlive(headingId)).toBe(docB.isAlive(headingId));
  });

  it('并发移动同一节点：两端收敛到同一个位置', () => {
    const { project, pageId, rootId, headingId } = base();
    const docA = new CollabDoc('a');
    const docB = new CollabDoc('b');
    seedDocFromProject(docA, project);
    seedDocFromProject(docB, project);

    const page = project.pages.find((entry) => entry.id === pageId)!;
    const path = pathOf(page.root, rootId)!;
    const moveToEndA: Command = { id: 'm-a', label: '移到末尾', patches: [{ op: 'move', path, index: 2, before: { parentId: rootId, index: 0 } }] };
    const moveToStartB: Command = { id: 'm-b', label: '移到开头', patches: [{ op: 'move', path, index: 0, before: { parentId: rootId, index: 0 } }] };

    const opsA = opsFromCommand(docA, project, pageId, moveToEndA);
    const opsB = opsFromCommand(docB, project, pageId, moveToStartB);
    docA.applyAll(opsB);
    docB.applyAll(opsA);

    expect(JSON.stringify(projectFromDoc(docA))).toBe(JSON.stringify(projectFromDoc(docB)));
    // 节点还在，只是位置按 LWW 定格
    const children = projectFromDoc(docA).pages[0].root.children!;
    expect(children.some((node) => node.id === headingId)).toBe(true);
  });
});

describe('opsFromCommand 的游标重建', () => {
  it('多 patch 命令用增量投影重建游标，且不留下监听器', () => {
    const { project, pageId, rootId } = base();
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);

    // 一条命令里三条 patch：后一条的 path 依赖前一条的结果（插了两个块再插第三个）
    const page = project.pages.find((entry) => entry.id === pageId)!;
    const path = pathOf(page.root, rootId)!;
    const command: Command = {
      id: 'multi',
      label: '批量插入',
      patches: [
        { op: 'insert', path, index: 0, after: createElementNode('nav') },
        { op: 'insert', path, index: 1, after: createElementNode('main') },
        { op: 'insert', path, index: 2, after: createElementNode('footer') }
      ]
    };

    const before = doc.subscriberCount;
    const ops = opsFromCommand(doc, project, pageId, command);
    expect(ops.length).toBeGreaterThan(0);
    // 临时投影器用完必须收干净，否则每个命令都会在 doc 上挂一个监听器
    expect(doc.subscriberCount).toBe(before);

    // 结果仍与「逐条用全量重建」一致
    const merged = projectFromDoc(doc);
    expect(merged.pages[0].root.children!.map((node) => (node.kind === 'element' ? node.tag : '#text'))).toEqual([
      'nav',
      'main',
      'footer',
      'h2',
      'p'
    ]);
  });
});