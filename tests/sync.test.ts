/**
 * 协作接缝：版本向量、序号缺口、回环抑制，以及两个真实编辑器之间的单向同步。
 *
 * 这里能测的是「接缝对不对」；并发合并正确性无法用这些用例证明——
 * 那是 CRDT/OT 的事，当前实现明确不支持（见 docs/arch/2026-12-08-collaboration.md）。
 * 可合并的那条路是 `collab/bridge.ts`，见 tests/collab-two-editors.test.ts。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createLocalTransport, SyncBridge, type SyncMessage } from '../src/editor/core/sync';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 已销毁
    }
  }
  document.body.innerHTML = '';
});

function mount(name: string, project = createEmptyProject(name)): EditorApp {
  const host = document.createElement('div');
  document.body.append(host);
  const app = new EditorApp(host, project, {});
  apps.push(app);
  return app;
}

/** 手工造一条远端消息，避免依赖真实 UI 操作 */
function commandMessage(seq: number, nodeId: string): SyncMessage {
  return {
    kind: 'command',
    from: 'peer',
    seq,
    vector: { peer: seq },
    pageId: 'page-1',
    command: {
      id: `c${seq}`,
      label: '远端插入',
      patches: [
        {
          op: 'insert',
          path: [],
          index: 0,
          after: { id: nodeId, kind: 'text', text: `远端 ${seq}` } as never
        }
      ]
    }
  };
}

describe('SyncBridge 协议层', () => {
  it('首条消息就跳号时报缺口，不应用', () => {
    const applied: number[] = [];
    const gaps: number[] = [];
    const transport = createLocalTransport();
    const bridge = new SyncBridge({
      selfId: 'me',
      transport,
      apply: (_command, _pageId) => applied.push(1),
      onGap: ({ expected, received }) => gaps.push(expected * 100 + received)
    });
    bridge.start();
    transport.connect((message) => bridge['receive']?.(message));

    // 直接投喂 seq=3（模拟丢包）
    const receive = (bridge as unknown as { receive(m: SyncMessage): void }).receive.bind(bridge);
    receive(commandMessage(3, 'n3'));
    expect(applied).toHaveLength(0);
    expect(gaps).toEqual([1 * 100 + 3]);
    bridge.stop();
  });

  it('按序到达才应用，重复投递被忽略', () => {
    const applied: string[] = [];
    const transport = createLocalTransport();
    const bridge = new SyncBridge({
      selfId: 'me',
      transport,
      apply: (command) => applied.push(command.id)
    });
    bridge.start();
    const receive = (bridge as unknown as { receive(m: SyncMessage): void }).receive.bind(bridge);

    receive(commandMessage(1, 'n1'));
    receive(commandMessage(1, 'n1'));
    receive(commandMessage(2, 'n2'));
    expect(applied).toEqual(['c1', 'c2']);
    expect(bridge.vector).toEqual({ peer: 2, me: 0 });
    bridge.stop();
  });

  it('自己发的消息（总线回显）不会二次应用', () => {
    const transport = createLocalTransport();
    let applied = 0;
    const bridge = new SyncBridge({ selfId: 'me', transport, apply: () => (applied += 1) });
    bridge.start();
    transport.send({ ...commandMessage(1, 'x'), from: 'me' });
    expect(applied).toBe(0);
    bridge.stop();
  });

  it('应用远端命令期间本地 push 被抑制（防乒乓）', () => {
    const transport = createLocalTransport();
    const sent: SyncMessage[] = [];
    const spyTransport = { send: (m: SyncMessage) => sent.push(m), subscribe: () => () => undefined };
    const bridge = new SyncBridge({
      selfId: 'me',
      transport: spyTransport,
      apply: () => {
        // 模拟「回放触发本地提交」
        bridge.push({ id: 'inner', label: 'inner', patches: [] }, 'page-1');
      }
    });
    bridge.start();
    void transport;
    const receive = (bridge as unknown as { receive(m: SyncMessage): void }).receive.bind(bridge);
    receive(commandMessage(1, 'n1'));
    expect(sent).toHaveLength(0);

    bridge.push({ id: 'outer', label: 'outer', patches: [] }, 'page-1');
    expect(sent).toHaveLength(1);
    expect(bridge.vector.me).toBe(1);
    bridge.stop();
  });

  it('对方记录的我的 seq 超前时上报 onBehind', () => {
    const behind: Array<{ local: number; remote: number }> = [];
    const bridge = new SyncBridge({
      selfId: 'me',
      transport: createLocalTransport(),
      apply: () => undefined,
      onBehind: (info) => behind.push({ local: info.local, remote: info.remote })
    });
    const receive = (bridge as unknown as { receive(m: SyncMessage): void }).receive.bind(bridge);
    receive({ ...commandMessage(1, 'n1'), vector: { peer: 1, me: 5 } });
    expect(behind).toEqual([{ local: 0, remote: 5 }]);
  });
});

describe('两个编辑器的单向同步', () => {
  it('A 插入节点后 B 收到同样的节点，且 B 不再回传', () => {
    // 协作的前提是「两端是同一份文档」：id 必须一致，所以这里共用一个固定 pageId
    const shared = createEmptyProject('shared');
    shared.pages[0].id = 'page-1';
    const a = mount('A', structuredClone(shared));
    const b = mount('B', structuredClone(shared));
    const busA = createLocalTransport();
    const busB = createLocalTransport();
    // 简单总线：A 发出的消息转投给 B，B 发出的转投给 A
    const linkA = new SyncBridge({
      selfId: 'A',
      transport: { send: (m) => busB.send(m), subscribe: (h) => busA.subscribe(h) },
      apply: (command, pageId) => a.applyRemoteCommand(command, pageId)
    });
    let bSends = 0;
    const linkB = new SyncBridge({
      selfId: 'B',
      transport: {
        send: (m) => {
          bSends += 1;
          busA.send(m);
        },
        subscribe: (h) => busB.subscribe(h)
      },
      apply: (command, pageId) => b.applyRemoteCommand(command, pageId)
    });
    a.attachSync(linkA);
    b.attachSync(linkB);
    linkA.start();
    linkB.start();

    const pageId = a.getState().pageId;
    const before = b.getState().nodeCount;
    linkA.push(
      {
        id: 'cmd1',
        label: '插入',
        patches: [
          {
            op: 'insert',
            path: [],
            index: 0,
            after: { id: 'sync-node', kind: 'text', text: '远端文字' } as never
          }
        ]
      },
      pageId
    );

    // B 真的多了一个节点
    expect(b.getState().nodeCount).toBe(before + 1);
    // B 应用远端命令不应再往外发（否则 A 会收到自己的改动）
    expect(bSends).toBe(0);

    linkA.stop();
    linkB.stop();
  });
});