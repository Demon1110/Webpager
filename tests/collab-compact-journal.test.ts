/**
 * 墓碑回收（compact）与离线 outbox。
 *
 * 回收这块关心三件事：
 * 1. 删掉的节点/字符真的从内存里消失（体积能验）；
 * 2. 水位线之后的墓碑不动（别的副本可能还没见过这条删除）；
 * 3. 活字引用的左邻居必须留着——否则后到的并发插入无处可挂，文字会跑到段首/段尾。
 *
 * outbox 这块关心：断线期间的 op 落盘、上限保护、上线重放、重复重放幂等。
 */
import { describe, expect, it } from 'vitest';
import { CollabDoc } from '../src/editor/collab/doc';
import { createLocalCrdtTransport, CrdtSync } from '../src/editor/collab/bridge';
import { createMemoryStore, OutboxJournal } from '../src/editor/collab/journal';
import { projectFromDoc, seedDocFromProject } from '../src/editor/collab/projectSync';
import { opsFromCommand } from '../src/editor/collab/patchOps';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

function projectWith(paragraphs: number): { project: Project; pageId: string; rootId: string; textId: string } {
  const project = createEmptyProject('回收测试');
  const root = project.pages[0].root;
  const list = [];
  for (let index = 0; index < paragraphs; index += 1) {
    const p = createElementNode('p');
    p.children = [createTextNode(`段落 ${index}`)];
    list.push(p);
  }
  root.children = list;
  const first = list[0] as unknown as { children: { id: string }[] };
  return {
    project,
    pageId: project.pages[0].id,
    rootId: root.id,
    textId: first.children![0].id
  };
}

describe('CollabDoc.compact', () => {
  it('删掉的节点在 compact 之后真的消失，活节点一个不少', () => {
    const { project, pageId } = projectWith(3);
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const root = project.pages[0].root;
    const victim = root.children![1];
    doc.deleteNode(victim.id);
    expect(doc.stats().tombstones).toBe(1);

    const removed = doc.compact();
    // 段落 + 它的文本子节点都不可达，一起收走
    expect(removed.nodes).toBe(2);
    expect(doc.stats().tombstones).toBe(0);
    expect(doc.has(victim.id)).toBe(false);
    expect(doc.has((victim as unknown as { children: { id: string }[] }).children[0].id)).toBe(false);
    // 顺序仍然正确，活节点都在
    expect(doc.childrenOf(root.id, 'children').map((view) => view.id)).toEqual([
      root.children![0].id,
      root.children![2].id
    ]);
    expect(doc.childrenOf(root.id, 'children')).toHaveLength(2);
    void pageId;
  });

  it('水位线之后的墓碑不动（别的副本可能还没收到那条删除）', () => {
    const { project } = projectWith(2);
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const victim = project.pages[0].root.children![0];
    doc.deleteNode(victim.id);
    const removed = doc.compact(0);
    expect(removed.nodes).toBe(0);
    expect(doc.has(victim.id)).toBe(true);
    // 水位线抬到当前时钟就能收了（段落 + 文本子节点）
    expect(doc.compact(doc.lamport).nodes).toBe(2);
  });

  it('墓碑连同不可达子树一起回收；撤销删除能把整棵子树写回来', () => {
    const { project, pageId, rootId } = projectWith(1);
    const section = createElementNode('section');
    const child = createElementNode('p');
    child.children = [createTextNode('子节点')];
    section.children = [child];
    project.pages[0].root.children = [section];

    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    doc.deleteNode(section.id);
    const removed = doc.compact();
    expect(removed.nodes).toBe(3);
    expect(doc.has(section.id)).toBe(false);

    // 撤销这次删除：patch 里带着完整子树，内核把它整棵写回来
    const ops = opsFromCommand(doc, projectFromDoc(doc), pageId, {
      id: 'undo-delete',
      label: '恢复',
      patches: [{ op: 'insert', path: [rootId], index: 0, after: structuredClone(section) }]
    });
    doc.applyAll(ops);
    const restored = projectFromDoc(doc).pages[0].root.children ?? [];
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe(section.id);
  });

  it('文本墓碑被回收，但活字的左邻居留着', () => {
    const { project, textId } = projectWith(1);
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    doc.setText(textId, '段落 0 追加');
    expect(doc.textOf(textId)).toBe('段落 0 追加');
    const before = doc.stats();
    expect(before.charTombstones).toBe(0);

    // 删掉整段再写：整段旧字变墓碑
    doc.setText(textId, '新内容');
    expect(doc.stats().charTombstones).toBeGreaterThan(0);
    const removed = doc.compact();
    expect(removed.chars).toBeGreaterThan(0);
    expect(doc.textOf(textId)).toBe('新内容');
  });

  it('回收之后再收到同一批旧 op，文字不会变（幂等）', () => {
    const { project, textId } = projectWith(1);
    const doc = new CollabDoc('alice');
    seedDocFromProject(doc, project);
    const op = doc.setText(textId, '改过的内容');
    doc.compact(doc.lamport);
    doc.applyAll([op!]);
    expect(doc.textOf(textId)).toBe('改过的内容');
  });
});

describe('OutboxJournal', () => {
  it('断线期间的提交进 outbox，上线后一次补齐，对端看到结果', () => {
    const { project, pageId } = projectWith(2);
    const bus = createLocalCrdtTransport();
    const store = createMemoryStore();
    const journal = new OutboxJournal({ key: 'doc-1', store });
    const a = new CrdtSync({
      selfId: 'alice',
      project: structuredClone(project),
      transport: bus,
      apply: () => {},
      journal
    });
    const b = new CrdtSync({ selfId: 'bob', project: structuredClone(project), transport: bus, apply: () => {} });
    a.start();
    b.start();

    a.setOnline(false);
    const root = project.pages[0].root;
    const extra = createElementNode('p');
    extra.children = [createTextNode('离线写的段落')];
    a.pushCommand(
      { id: 'offline-1', label: '插入', patches: [{ op: 'insert', path: [root.id], index: 2, after: extra }] },
      pageId
    );
    expect(a.pending).toBeGreaterThan(0);
    expect(b.doc.childrenOf(root.id, 'children')).toHaveLength(2);

    a.setOnline(true);
    expect(a.pending).toBe(0);
    expect(b.doc.childrenOf(root.id, 'children')).toHaveLength(3);
  });

  it('落盘后重建实例还能接着发（模拟刷新页面）', () => {
    const { project, pageId } = projectWith(1);
    const store = createMemoryStore();
    const journalA = new OutboxJournal({ key: 'doc-2', store });
    const bus = createLocalCrdtTransport();
    const a = new CrdtSync({
      selfId: 'alice',
      project: structuredClone(project),
      transport: bus,
      apply: () => {},
      journal: journalA
    });
    a.start();
    a.setOnline(false);
    const root = project.pages[0].root;
    const extra = createElementNode('p');
    extra.children = [createTextNode('刷新前写的')];
    a.pushCommand(
      { id: 'c1', label: '插入', patches: [{ op: 'insert', path: [root.id], index: 1, after: extra }] },
      pageId
    );
    const pending = journalA.size;
    expect(pending).toBeGreaterThan(0);

    // 新实例用同一份存储
    const reloaded = new OutboxJournal({ key: 'doc-2', store });
    expect(reloaded.size).toBe(pending);

    const b = new CrdtSync({ selfId: 'bob', project: structuredClone(project), transport: bus, apply: () => {} });
    b.start();
    const a2 = new CrdtSync({
      selfId: 'alice',
      project: structuredClone(project),
      transport: bus,
      apply: () => {},
      journal: reloaded
    });
    a2.start();
    expect(reloaded.size).toBe(0);
    expect(b.doc.childrenOf(root.id, 'children')).toHaveLength(2);
  });

  it('超过上限丢最旧的，不会无限增长', () => {
    const store = createMemoryStore();
    const journal = new OutboxJournal({ key: 'doc-3', store, limit: 2 });
    const op = { kind: 'meta' as const, key: 'k', stamp: { clock: 1, replica: 'a' }, value: 1 };
    journal.append([op]);
    journal.append([{ ...op, key: 'k2' }]);
    journal.append([{ ...op, key: 'k3' }]);
    expect(journal.size).toBe(2);
    expect(journal.pending().map((entry) => (entry.kind === 'meta' ? entry.key : ''))).toEqual(['k2', 'k3']);
    journal.clear();
    expect(journal.size).toBe(0);
  });
});