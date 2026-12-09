/**
 * 两个**真实编辑器**并发编辑同一份工程：这是本轮 CRDT 的端到端验收。
 *
 * 与 `sync.test.ts` 的区别：那边测协议层（序号、缺口、回环），这边测的是
 * 「A 和 B 同时改，改完两边看到的东西一模一样」—— 旧 patch 栈做不到的那件事。
 *
 * 用 jsdom 里的两个 `EditorApp` + 进程内总线，不依赖浏览器。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { CrdtSync, createLocalCrdtTransport, type CrdtMessage, type CrdtTransport } from '../src/editor/collab/bridge';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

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

/** 两端共享一台「服务器」：收到消息后转发给除发送者以外的所有人（模拟广播） */
function broadcastTransport(): CrdtTransport & { members: Set<string> } {
  const members = new Set<string>();
  const handlers = new Map<string, (message: CrdtMessage) => void>();
  return {
    members,
    send(message) {
      for (const [id, handler] of handlers) {
        if (id === message.from) continue;
        handler(structuredClone(message));
      }
    },
    subscribe(handler) {
      const id = `sub-${handlers.size}-${Math.random().toString(36).slice(2, 6)}`;
      handlers.set(id, handler);
      members.add(id);
      return () => {
        handlers.delete(id);
        members.delete(id);
      };
    }
  };
}

function baseProject(): Project {
  const project = createEmptyProject('并发协作');
  const heading = createElementNode('h2');
  heading.children = [createTextNode('原标题')];
  project.pages[0].root.children = [heading];
  return project;
}

function mount(project: Project): EditorApp {
  const host = document.createElement('div');
  document.body.append(host);
  const app = new EditorApp(host, structuredClone(project), {});
  apps.push(app);
  return app;
}

describe('两个编辑器并发编辑（CRDT）', () => {
  it('A 插段落、B 改标题：互换后两边完全一致，两条改动都在', () => {
    const project = baseProject();
    const headingId = project.pages[0].root.children![0].id;
    const rootId = project.pages[0].root.id;

    const a = mount(project);
    const b = mount(project);
    const transport = broadcastTransport();

    // 两端从同一基线接入
    const syncA = new CrdtSync({
      selfId: 'alice',
      project: structuredClone(project),
      transport,
      apply: (next) => a.applyRemoteProject(next)
    });
    const syncB = new CrdtSync({
      selfId: 'bob',
      project: structuredClone(project),
      transport,
      apply: (next) => b.applyRemoteProject(next)
    });
    a.attachCrdt(syncA);
    b.attachCrdt(syncB);
    syncA.start();
    syncB.start();

    // A：在标题后面插一个段落
    const paragraph = createElementNode('p');
    paragraph.children = [createTextNode('A 写的段落')];
    expect(a.Nodes.insert(paragraph, rootId, undefined, 1)).toBeTruthy();

    // B：改标题文字（同时，还没收到 A 的操作）
    expect(b.Nodes.update(headingId, { children: [createTextNode('B 改的标题')] })).toBeTruthy();

    const rootA = a.Nodes.root();
    const rootB = b.Nodes.root();
    expect(rootA.kind === 'element' && rootA.children?.length).toBe(2);
    expect(rootB.kind === 'element' && rootB.children?.length).toBe(2);

    // 收敛：两端结构、文字都一致（`updatedAt` 是每端各自刷新的本地时间戳，不参与合并）
    const normalize = (app: EditorApp) => {
      const { updatedAt: _ignored, ...rest } = app.currentProject();
      return JSON.stringify(rest);
    };
    expect(normalize(a)).toBe(normalize(b));
    const merged = a.currentProject().pages[0].root;
    expect(merged.kind === 'element' && merged.children?.map((node) => (node.kind === 'element' ? node.tag : '#text'))).toEqual([
      'h2',
      'p'
    ]);
    const heading = merged.kind === 'element' ? merged.children?.[0] : undefined;
    expect(heading?.kind === 'element' && heading.children?.[0].kind === 'text' && heading.children[0].text).toBe(
      'B 改的标题'
    );

    syncA.stop();
    syncB.stop();
  });

  it('本地不再接收自己的回环：A 的改动不会把 A 自己再刷一遍', () => {
    const project = baseProject();
    const rootId = project.pages[0].root.id;
    const a = mount(project);
    const transport = createLocalCrdtTransport();

    let applied = 0;
    const sync = new CrdtSync({
      selfId: 'solo',
      project: structuredClone(project),
      transport,
      apply: () => {
        applied += 1;
      }
    });
    a.attachCrdt(sync);
    sync.start();

    const node = createElementNode('section');
    a.Nodes.insert(node, rootId, undefined, 0);

    // 自己发的消息在 receive 里被 from === selfId 挡掉
    for (const message of transport.log) sync.receive(message);
    expect(applied).toBe(0);
    sync.stop();
  });
});