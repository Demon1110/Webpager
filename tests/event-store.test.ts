import { beforeEach, describe, expect, it } from 'vitest';
import { EventStore, eventIdOf, replay } from '../src/editor/collab/eventStore';
import { createMemoryStore } from '../src/editor/collab/journal';
import { CollabDoc, ROOT, type CrdtOp } from '../src/editor/collab/doc';

function nodeOp(id: string, clock: number, fields?: Record<string, unknown>): CrdtOp {
  return {
    kind: 'node',
    id,
    stamp: { clock, replica: 'r1' },
    place: { parent: ROOT, slot: 'pages', ord: `a${clock}` },
    fields: fields ?? { kind: 'element', tag: 'div' },
    alive: true
  };
}

describe('事件溯源 EventStore', () => {
  let store: ReturnType<typeof createMemoryStore>;
  beforeEach(() => {
    store = createMemoryStore();
  });

  it('追加事件递增序号', () => {
    const es = new EventStore({ store, key: 'e1' });
    expect(es.append(nodeOp('n1', 1))?.seq).toBe(1);
    expect(es.append(nodeOp('n2', 2))?.seq).toBe(2);
    expect(es.size).toBe(2);
    expect(es.lastSeq).toBe(2);
  });

  it('同一 op 指纹追加被忽略（幂等）', () => {
    const es = new EventStore({ store, key: 'e2' });
    es.append(nodeOp('n1', 1));
    const dup = es.append(nodeOp('n1', 1));
    expect(dup).toBeNull();
    expect(es.size).toBe(1);
  });

  it('eventIdOf 对同一 op 稳定、对不同 op 不同', () => {
    const a = nodeOp('n1', 1);
    expect(eventIdOf(a)).toBe(eventIdOf(nodeOp('n1', 1)));
    expect(eventIdOf(a)).not.toBe(eventIdOf(nodeOp('n2', 1)));
  });

  it('origin 被记录（审计用）', () => {
    const es = new EventStore({ store, key: 'e3' });
    es.append(nodeOp('n1', 1), 'remote');
    expect(es.all()[0].origin).toBe('remote');
    expect(es.all()[0].at).toMatch(/^\d{4}-/);
  });

  it('回放事件序列与直接 apply 结果一致', () => {
    const ops = [nodeOp('n1', 1), nodeOp('n2', 2), nodeOp('n3', 3)];
    const direct = new CollabDoc('r1');
    for (const op of ops) direct.apply(op);

    const es = new EventStore({ store, key: 'e4' });
    es.appendAll(ops);
    const replayed = new CollabDoc('r1');
    const applied = replay(es.all(), (op) => replayed.apply(op));

    expect(applied).toBe(3);
    expect(replayed.has('n1')).toBe(direct.has('n1'));
    expect(replayed.has('n3')).toBe(direct.has('n3'));
  });

  it('重复回放幂等（第二次生效 0 条）', () => {
    const es = new EventStore({ store, key: 'e5' });
    es.appendAll([nodeOp('n1', 1), nodeOp('n2', 2)]);
    const doc = new CollabDoc('r1');
    expect(replay(es.all(), (op) => doc.apply(op))).toBe(2);
    expect(replay(es.all(), (op) => doc.apply(op))).toBe(0);
  });

  it('快照记录序号，since 只返回之后的事件', () => {
    const es = new EventStore({ store, key: 'e6' });
    es.appendAll([nodeOp('n1', 1), nodeOp('n2', 2), nodeOp('n3', 3)]);
    es.makeSnapshot(2, { nodes: ['n1', 'n2'] });
    expect(es.snapshotSeq).toBe(2);
    expect(es.getSnapshot()?.state).toEqual({ nodes: ['n1', 'n2'] });
    expect(es.since(2).map((e) => e.op.kind === 'node' && e.op.id)).toEqual(['n3']);
  });

  it('快照 + 增量回放 = 全量回放的最终状态', () => {
    const es = new EventStore({ store, key: 'e7' });
    es.appendAll([nodeOp('n1', 1), nodeOp('n2', 2), nodeOp('n3', 3), nodeOp('n4', 4)]);
    es.makeSnapshot(2, null);
    const doc = new CollabDoc('r1');
    doc.apply(nodeOp('n1', 1));
    doc.apply(nodeOp('n2', 2));
    replay(es.since(es.snapshotSeq), (op) => doc.apply(op));
    expect(doc.has('n4')).toBe(true);
  });

  it('limit + 快照裁剪：快照之前的事件被丢弃', () => {
    const es = new EventStore({ store, key: 'e8', limit: 2 });
    es.appendAll([nodeOp('n1', 1), nodeOp('n2', 2), nodeOp('n3', 3), nodeOp('n4', 4)]);
    es.makeSnapshot(3, { ok: true });
    expect(es.all().every((e) => e.seq > 3)).toBe(true);
    expect(es.size).toBe(1);
  });

  it('跨实例持久化：新 EventStore 从同一 store 恢复', () => {
    const a = new EventStore({ store, key: 'e9' });
    a.append(nodeOp('n1', 1));
    a.makeSnapshot(1, { x: 1 });
    const b = new EventStore({ store, key: 'e9' });
    expect(b.size).toBe(1);
    expect(b.lastSeq).toBe(1);
    expect(b.getSnapshot()?.state).toEqual({ x: 1 });
  });

  it('clear 清空一切', () => {
    const es = new EventStore({ store, key: 'e10' });
    es.append(nodeOp('n1', 1));
    es.makeSnapshot(1, {});
    es.clear();
    expect(es.size).toBe(0);
    expect(es.getSnapshot()).toBeNull();
    expect(es.lastSeq).toBe(0);
  });

  it('损坏的持久化数据被丢弃而不抛错', () => {
    store.set('bad', '{not json');
    expect(() => new EventStore({ store, key: 'bad' })).not.toThrow();
    expect(store.get('bad')).toBeNull();
  });

  it('多实例 EventStore 不串数据', () => {
    const a = new EventStore({ store, key: 'a' });
    const b = new EventStore({ store, key: 'b' });
    a.append(nodeOp('n1', 1));
    expect(b.size).toBe(0);
  });
});
