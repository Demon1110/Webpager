/**
 * EventStore 接入 CrdtSync 的集成验收：
 * 本地与远端 op 都进日志、日志可回放重建文档、不传时可选用。
 */
import { describe, expect, it } from 'vitest';
import { CrdtSync, createLocalCrdtTransport } from '../src/editor/collab/bridge';
import { EventStore, replay } from '../src/editor/collab/eventStore';
import { CollabDoc } from '../src/editor/collab/doc';
import { createMemoryStore } from '../src/editor/collab/journal';
import { seedDocFromProject } from '../src/editor/collab/projectSync';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

function base(): { project: Project; pageId: string; rootId: string } {
  const project = createEmptyProject('evt');
  project.pages[0].root.children = [createElementNode('h2')];
  return { project, pageId: project.pages[0].id, rootId: project.pages[0].root.id };
}

function insertCommand(rootId: string, tag: string) {
  const node = createElementNode(tag);
  node.children = [createTextNode(`${tag} 文本`)];
  return {
    id: `cmd-${tag}`,
    label: `插入 ${tag}`,
    patches: [{ op: 'insert' as const, path: [rootId], index: 1, after: node }]
  };
}

describe('EventStore × CrdtSync', () => {
  it('本地命令产生的 op 记入 eventStore（origin=local）', () => {
    const { project, pageId, rootId } = base();
    const es = new EventStore({ store: createMemoryStore(), key: 'local' });
    const bus = createLocalCrdtTransport();
    const sync = new CrdtSync({ selfId: 'a', project: structuredClone(project), transport: bus, apply: () => undefined, eventStore: es });
    sync.start();
    sync.pushCommand(insertCommand(rootId, 'p'), pageId);

    expect(es.size).toBeGreaterThan(0);
    expect(es.all().every((e) => e.origin === 'local')).toBe(true);
  });

  it('远端 op 记入 eventStore（origin=remote）', () => {
    const { project, pageId, rootId } = base();
    const aStore = new EventStore({ store: createMemoryStore(), key: 'a' });
    const bStore = new EventStore({ store: createMemoryStore(), key: 'b' });
    const bus = createLocalCrdtTransport();
    const a = new CrdtSync({ selfId: 'a', project: structuredClone(project), transport: bus, apply: () => undefined, eventStore: aStore });
    const b = new CrdtSync({ selfId: 'b', project: structuredClone(project), transport: bus, apply: () => undefined, eventStore: bStore });
    a.start();
    b.start();
    a.pushCommand(insertCommand(rootId, 'p'), pageId);

    expect(aStore.size).toBeGreaterThan(0);
    expect(bStore.all().some((e) => e.origin === 'remote')).toBe(true);
  });

  it('日志回放能重建等价文档状态', () => {
    const { project, pageId, rootId } = base();
    const es = new EventStore({ store: createMemoryStore(), key: 'replay' });
    const bus = createLocalCrdtTransport();
    const sync = new CrdtSync({ selfId: 'a', project: structuredClone(project), transport: bus, apply: () => undefined, eventStore: es });
    sync.start();
    sync.pushCommand(insertCommand(rootId, 'p'), pageId);

    // 基线：把同一工程种进一个新 doc，再应用日志里的全部事件
    const rebuilt = new CollabDoc('a');
    seedDocFromProject(rebuilt, project);
    const before = rebuilt.view().nodes.length;
    const applied = replay(es.all(), (op) => rebuilt.apply(op));
    expect(applied).toBe(es.size);
    // 回放确实新增了节点（日志里的 insert op 生效）
    expect(rebuilt.view().nodes.length).toBeGreaterThan(before);
    // 日志里的每个 node op 的 id 都在重建后的 doc 里
    for (const e of es.all()) if (e.op.kind === 'node') expect(rebuilt.has(e.op.id)).toBe(true);
  });

  it('不传 eventStore 时行为不变（可选接入）', () => {
    const { project, pageId, rootId } = base();
    const bus = createLocalCrdtTransport();
    const sync = new CrdtSync({ selfId: 'a', project: structuredClone(project), transport: bus, apply: () => undefined });
    sync.start();
    expect(() => sync.pushCommand(insertCommand(rootId, 'p'), pageId)).not.toThrow();
  });
});
