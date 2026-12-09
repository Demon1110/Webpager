/**
 * 版本向量与水线：compact 的安全边界。
 *
 * 要证明三件事：
 * 1. 向量算术按分量比（缺键按 0，也就是「没见过」）；
 * 2. 标量 lamport 不能当水位线，向量能——两端各自的 12 号 op 毫无关系；
 * 3. 对端没上报前回收不动，上报之后水线才上移。
 */
import { describe, expect, it } from 'vitest';
import { covers, mergeVector, minVector, WatermarkTracker } from '../src/editor/collab/watermark';
import { CollabDoc } from '../src/editor/collab/doc';
import { CrdtSync, createLocalCrdtTransport } from '../src/editor/collab/bridge';
import { seedDocFromProject } from '../src/editor/collab/projectSync';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';

function threeParagraphs() {
  const project = createEmptyProject('水线测试');
  const root = project.pages[0].root;
  root.children = [0, 1, 2].map((index) => {
    const paragraph = createElementNode('p');
    paragraph.children = [createTextNode(`段落 ${index}`)];
    return paragraph;
  });
  return { project, pageId: project.pages[0].id, root };
}

describe('版本向量算术', () => {
  it('取最小按分量，缺键按 0；合并取大', () => {
    expect(minVector({ alice: 5, bob: 3 }, { alice: 2, bob: 9 })).toEqual({ alice: 2, bob: 3 });
    // 右边缺 bob → bob 分量为 0（右边没见过 bob 的任何 op）
    expect(minVector({ alice: 5, bob: 3 }, { alice: 7 })).toEqual({ alice: 5, bob: 0 });
    expect(mergeVector({ alice: 1 }, { alice: 4, bob: 2 })).toEqual({ alice: 4, bob: 2 });
  });

  it('covers 只认分量不小于的戳；没听说过的端一律不覆盖', () => {
    expect(covers({ alice: 3 }, { replica: 'alice', clock: 3 })).toBe(true);
    expect(covers({ alice: 3 }, { replica: 'alice', clock: 4 })).toBe(false);
    expect(covers({ alice: 9 }, { replica: 'bob', clock: 1 })).toBe(false);
  });
});

describe('WatermarkTracker', () => {
  it('没有视图时水线为空；单端的水线就是它自己', () => {
    const tracker = new WatermarkTracker({ self: 'alice' });
    expect(tracker.watermark()).toEqual({});
    tracker.report('alice', { alice: 4 });
    expect(tracker.watermark()).toEqual({ alice: 4 });
  });

  it('多端取逐分量最小；新端没见过的分量归零', () => {
    const tracker = new WatermarkTracker({ self: 'alice' });
    tracker.report('alice', { alice: 6, bob: 2 });
    tracker.report('bob', { alice: 4, bob: 5 });
    expect(tracker.watermark()).toEqual({ alice: 4, bob: 2 });

    const late = new WatermarkTracker({ self: 'alice' });
    late.report('alice', { alice: 6, bob: 2 });
    late.report('carol', { carol: 3 });
    expect(late.watermark()).toEqual({ alice: 0, bob: 0, carol: 0 });
  });

  it('超时未上报的端被剔除，水线上移；forget 立刻生效', () => {
    let now = 1000;
    const tracker = new WatermarkTracker({ self: 'alice', timeoutMs: 100, now: () => now });
    tracker.report('alice', { alice: 3 });
    tracker.report('bob', { alice: 3 }, now);
    expect(tracker.watermark()).toEqual({ alice: 3 });

    now += 500;
    expect(tracker.prune()).toEqual(['bob']);
    expect(tracker.peers()).toEqual(['alice']);

    tracker.report('bob', { alice: 1 }, now);
    expect(tracker.watermark()).toEqual({ alice: 1 });
    tracker.forget('bob');
    expect(tracker.watermark()).toEqual({ alice: 3 });
  });
});

describe('CollabDoc 用向量回收', () => {
  it('空向量什么都不回收；自己的向量能覆盖自己删的节点', () => {
    const { project, root } = threeParagraphs();
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const victim = root.children![1];
    doc.deleteNode(victim.id);
    expect(doc.stats().tombstones).toBe(1);

    // 什么都没确认过 → 不发工资
    expect(doc.compact({}).nodes).toBe(0);
    expect(doc.stats().tombstones).toBe(1);

    // 自己的向量覆盖了自己发出的删除
    const removed = doc.compact(doc.vector());
    expect(removed.nodes).toBe(2); // 段落 + 它的文本子节点
    expect(doc.has(victim.id)).toBe(false);
  });

  it('别人发的删除，自己的向量覆盖不到——水线里要有对方的分量', () => {
    const { project, root } = threeParagraphs();
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const victim = root.children![0];
    // 模拟一条来自 peer 的删除（stamp 是 peer 的）
    doc.apply({ kind: 'node', id: victim.id, stamp: { clock: 900, replica: 'peer' }, alive: false });

    // 只拿自己的分量：peer 的 900 号不在里面，删不动
    expect(doc.compact({ solo: doc.vector().solo! }).nodes).toBe(0);
    expect(doc.stats().tombstones).toBe(1);
    // 把对方分量补齐才收得动
    expect(doc.compact({ ...doc.vector(), peer: 900 }).nodes).toBe(2);
  });
});

describe('CrdtSync 水线', () => {
  it('对端上报前回收不动，上报后 compactSafe 才真的删', () => {
    const { project, root, pageId } = threeParagraphs();
    const busA = createLocalCrdtTransport();
    const busB = createLocalCrdtTransport();
    busA.connect((message) => b.receive(message));
    busB.connect((message) => a.receive(message));

    const a = new CrdtSync({ selfId: 'alice', project: structuredClone(project), transport: busA, apply: () => {} });
    const b = new CrdtSync({ selfId: 'bob', project: structuredClone(project), transport: busB, apply: () => {} });
    a.start();
    b.start();

    const victim = root.children![2];
    a.pushCommand(
      { id: 'del-1', label: '删除', patches: [{ op: 'remove', path: [root.id, victim.id] }] } as never,
      pageId
    );

    // b 还没 ack：bob 以空向量在册，水线被拉到 0
    expect(a.watermark()).toEqual({ alice: 0, bob: 0 });
    expect(a.compactSafe().nodes).toBe(0);

    // b 确认并上报
    b.announceAck();
    expect(a.watermark().alice).toBeGreaterThan(0);
    const { nodes, watermark } = a.compactSafe();
    expect(nodes).toBeGreaterThan(0);
    expect(watermark.alice).toBeGreaterThan(0);
  });

  it('ack 不动文档：lamport 不变，只更新水线', () => {
    const { project } = threeParagraphs();
    const a = new CrdtSync({ selfId: 'alice', project, transport: createLocalCrdtTransport(), apply: () => {} });
    const before = a.doc.lamport;
    const alice = a.watermark().alice;
    a.receive({ kind: 'ack', from: 'bob', vector: { alice, bob: 12 } });
    expect(a.doc.lamport).toBe(before);
    // 逐分量：alice 取两边较小（bob 也看到了同样多），bob 分量本地是 0
    expect(a.watermark()).toEqual({ alice, bob: 0 });
  });

  it('写够 ackEvery 条 op 会广播 ack；自身进度进向量', () => {
    const { project, pageId, root } = threeParagraphs();
    const bus = createLocalCrdtTransport();
    const a = new CrdtSync({ selfId: 'alice', project, transport: bus, apply: () => {}, ackEvery: 50 });
    a.start();
    const acks = () => bus.log.filter((message) => message.kind === 'ack').length;
    const before = acks();

    const extra = createElementNode('p');
    extra.children = [createTextNode('新段落')];
    a.pushCommand({ id: 'c1', label: '插入', patches: [{ op: 'insert', path: [root.id], index: 1, after: extra }] } as never, pageId);
    a.pushCommand({ id: 'c2', label: '插入', patches: [{ op: 'insert', path: [root.id], index: 2, after: extra }] } as never, pageId);
    // 没到阈值：一条都没多
    expect(acks()).toBe(before);
    a.announceAck();
    expect(acks()).toBe(before + 1);
    expect(a.watermark().alice).toBeGreaterThan(0);
  });

  it('离线时 announceAck 不发；重连补发一次', () => {
    const { project } = threeParagraphs();
    const bus = createLocalCrdtTransport();
    const a = new CrdtSync({ selfId: 'alice', project, transport: bus, apply: () => {} });
    a.setOnline(false);
    const before = bus.log.filter((message) => message.kind === 'ack').length;
    a.announceAck();
    expect(bus.log.filter((message) => message.kind === 'ack').length).toBe(before);
    a.setOnline(true);
    expect(bus.log.filter((message) => message.kind === 'ack').length).toBe(before + 1);
  });
});