/**
 * 冲突检测（同锚点并发插入）与 presence 通道。
 *
 * 冲突这块要证的是：`bridge` 生成的锚点对确实能被远端插入命中（不是靠猜 ord），
 * 以及「不同位置插入不算冲突」「同一端自己连插两次不算冲突」。
 *
 * presence 这块：加入/离开、心跳超时剔除、节流只影响发送频率不影响最终状态。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CrdtSync, createLocalCrdtTransport } from '../src/editor/collab/bridge';
import { colorFor, PresenceChannel } from '../src/editor/collab/presence';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

function base(): { project: Project; pageId: string; rootId: string } {
  const project = createEmptyProject('并发冲突');
  const heading = createElementNode('h2');
  heading.children = [createTextNode('标题')];
  project.pages[0].root.children = [heading];
  return { project, pageId: project.pages[0].id, rootId: project.pages[0].root.id };
}

function pair(project: Project): { a: CrdtSync; b: CrdtSync } {
  const bus = createLocalCrdtTransport();
  const a = new CrdtSync({ selfId: 'alice', project: structuredClone(project), transport: bus, apply: () => {} });
  const b = new CrdtSync({ selfId: 'bob', project: structuredClone(project), transport: bus, apply: () => {} });
  a.start();
  b.start();
  return { a, b };
}

/**
 * 真并发：两端各拿一条独立通道，各自改完再互换 op。
 *
 * 用共享通道写不出来——那等于「A 先改完，B 才看到」，锚点自然不同，也就没有并发可测。
 */
function isolatedPair(project: Project): { a: CrdtSync; b: CrdtSync; exchange(): void } {
  const busA = createLocalCrdtTransport();
  const busB = createLocalCrdtTransport();
  const a = new CrdtSync({ selfId: 'alice', project: structuredClone(project), transport: busA, apply: () => {} });
  const b = new CrdtSync({ selfId: 'bob', project: structuredClone(project), transport: busB, apply: () => {} });
  a.start();
  b.start();
  return {
    a,
    b,
    exchange() {
      for (const message of [...busA.log]) b.receive(message);
      for (const message of [...busB.log]) a.receive(message);
    }
  };
}

function insertAt(_project: Project, _pageId: string, rootId: string, index: number, tag: string) {
  const node = createElementNode(tag);
  node.children = [createTextNode(`${tag} 文本`)];
  return {
    nodeId: node.id,
    command: {
      id: `cmd-${tag}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      label: `插入 ${tag}`,
      patches: [{ op: 'insert' as const, path: [rootId], index, after: node }]
    }
  };
}

describe('同锚点并发插入', () => {
  it('两端在同一位置各插一段：判为冲突，两个节点都在工程里', () => {
    const { project, pageId, rootId } = base();
    const { a, b, exchange } = isolatedPair(project);
    const mine = insertAt(project, pageId, rootId, 1, 'p');
    const theirs = insertAt(project, pageId, rootId, 1, 'section');

    a.pushCommand(mine.command, pageId);
    b.pushCommand(theirs.command, pageId);
    exchange();

    expect(a.conflicts.size).toBe(1);
    expect(b.conflicts.size).toBe(1);
    const conflict = a.conflicts.list()[0];
    expect([conflict.mine, conflict.theirs].sort()).toEqual([mine.nodeId, theirs.nodeId].sort());
    expect(a.doc.isAlive(mine.nodeId)).toBe(true);
    expect(a.doc.isAlive(theirs.nodeId)).toBe(true);
  });

  it('插在不同位置不算冲突', () => {
    const { project, pageId, rootId } = base();
    const { a, b } = pair(project);
    a.pushCommand(insertAt(project, pageId, rootId, 0, 'p').command, pageId);
    b.pushCommand(insertAt(project, pageId, rootId, 2, 'footer').command, pageId);
    expect(a.conflicts.size).toBe(0);
    expect(b.conflicts.size).toBe(0);
  });

  it('同一端连插两次不跟自己冲突', () => {
    const { project, pageId, rootId } = base();
    const { a } = pair(project);
    a.pushCommand(insertAt(project, pageId, rootId, 0, 'p').command, pageId);
    a.pushCommand(insertAt(project, pageId, rootId, 0, 'aside').command, pageId);
    expect(a.conflicts.size).toBe(0);
  });

  it('手动择一：保留我的会返回对方的节点 id，并把这条冲突清掉', () => {
    const { project, pageId, rootId } = base();
    const { a, b, exchange } = isolatedPair(project);
    const mine = insertAt(project, pageId, rootId, 0, 'p');
    const theirs = insertAt(project, pageId, rootId, 0, 'section');
    a.pushCommand(mine.command, pageId);
    b.pushCommand(theirs.command, pageId);
    exchange();
    const conflict = a.conflicts.list()[0];
    expect(a.conflicts.resolve(conflict.id, 'mine')).toBe(theirs.nodeId);
    expect(a.conflicts.size).toBe(0);
    // 换到 b 的视角：b 的「我的」是它自己那段，保留它会删掉 alice 的
    expect(b.conflicts.resolve(b.conflicts.list()[0].id, 'mine')).toBe(mine.nodeId);
  });
});

describe('PresenceChannel', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('两端互见：名单里出现对方，状态变化会更新', () => {
    const bus = createLocalCrdtTransport();
    const alice = new PresenceChannel({ selfId: 'alice', transport: bus, label: '阿丽' });
    const bob = new PresenceChannel({ selfId: 'bob', transport: bus, label: '小波' });
    alice.start();
    bob.start();
    expect(alice.list().map((peer) => peer.id)).toEqual(['bob']);
    expect(alice.list()[0].label).toBe('小波');
    expect(alice.list()[0].color).toBe(colorFor('bob'));

    bob.setState({ nodeId: 'n_1' }, true);
    expect(alice.list()[0].nodeId).toBe('n_1');
    alice.stop();
    bob.stop();
  });

  it('心跳超时后剔除离线成员', () => {
    const bus = createLocalCrdtTransport();
    const alice = new PresenceChannel({ selfId: 'alice', transport: bus, timeoutMs: 1000 });
    const bob = new PresenceChannel({ selfId: 'bob', transport: bus });
    alice.start();
    bob.start();
    expect(alice.size).toBe(1);
    alice.prune(Date.now() + 5000);
    expect(alice.size).toBe(0);
    alice.stop();
    bob.stop();
  });

  it('节流：密集 setState 只在窗口后发最后一次，最终状态一致', () => {
    vi.useFakeTimers();
    const bus = createLocalCrdtTransport();
    const alice = new PresenceChannel({ selfId: 'alice', transport: bus, throttleMs: 100 });
    const bob = new PresenceChannel({ selfId: 'bob', transport: bus });
    alice.start();
    bob.start();

    alice.setState({ nodeId: 'a' });
    alice.setState({ nodeId: 'b' });
    alice.setState({ nodeId: 'c' });
    expect(bob.list()[0]?.nodeId ?? null).not.toBe('c');
    vi.advanceTimersByTime(200);
    expect(bob.list()[0]?.nodeId).toBe('c');
    alice.stop();
    bob.stop();
  });

  it('自己发出去的消息不会被自己当成同伴', () => {
    const bus = createLocalCrdtTransport();
    const alice = new PresenceChannel({ selfId: 'alice', transport: bus });
    alice.start();
    expect(alice.size).toBe(0);
    alice.stop();
  });
});