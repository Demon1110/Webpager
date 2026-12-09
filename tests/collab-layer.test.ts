import { describe, expect, it, vi } from 'vitest';
import { createCollabLayer } from '../src/editor/ui/collabLayer';
import type { CollabConflict } from '../src/editor/collab/conflicts';
import type { Peer } from '../src/editor/collab/presence';

function setup(options: {
  conflicts?: CollabConflict[];
  peers?: Peer[];
  nodes?: string[];
}) {
  // 用可变容器读数据：paint 每次都重新取，才能测出「重画反映最新状态」
  const state = { conflicts: options.conflicts ?? [], peers: options.peers ?? [] };
  const root = document.createElement('div');
  root.className = 'wp-app';
  const canvas = document.createElement('div');
  canvas.className = 'wp-canvas';
  for (const id of options.nodes ?? []) {
    const el = document.createElement('div');
    el.setAttribute('data-wp-id', id);
    canvas.append(el);
  }
  root.append(canvas);
  document.body.append(root);

  const removed: string[] = [];
  const dismissed: string[] = [];
  const layer = createCollabLayer({
    canvas: () => canvas,
    portal: () => root,
    // 用「中文原文即键」的极简替身：插值自己算，重点是 DOM 结构而不是文案
    t: (path, params) =>
      params ? Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), path) : path,
    conflicts: () => state.conflicts,
    resolveConflict: (id, keep) => {
      const hit = state.conflicts.find((item) => item.id === id);
      if (!hit) return null;
      return keep === 'mine' ? hit.theirs : hit.mine;
    },
    dismissConflict: (id) => {
      dismissed.push(id);
      state.conflicts = state.conflicts.filter((item) => item.id !== id);
    },
    peers: () => state.peers,
    removeNode: (id) => {
      removed.push(id);
    },
    labelOf: (id) => `节点${id}`,
    selfId: () => 'alice'
  });

  return { root, canvas, layer, removed, dismissed, state };
}

const conflict = (over: Partial<CollabConflict> = {}): CollabConflict => ({
  id: 'c1',
  parent: 'root',
  slot: 'children',
  mine: 'n_a',
  theirs: 'n_b',
  peer: 'bob',
  at: 1,
  ...over
});

const peer = (over: Partial<Peer> = {}): Peer => ({
  id: 'bob',
  label: 'bob',
  color: '#f00',
  mode: 'caret',
  nodeId: 'n_c',
  lastSeen: 1,
  ...over
});

describe('createCollabLayer', () => {
  it('给冲突两端挂虚线类，给同伴位置挂 peer 类与颜色变量', () => {
    const { canvas } = setup({ conflicts: [conflict()], peers: [peer()], nodes: ['n_a', 'n_b', 'n_c'] });
    const at = (id: string) => canvas.querySelector<HTMLElement>(`[data-wp-id="${id}"]`)!;
    expect(at('n_a').classList.contains('wp-collab-conflict')).toBe(true);
    expect(at('n_b').classList.contains('wp-collab-conflict')).toBe(true);
    expect(at('n_c').classList.contains('wp-collab-peer')).toBe(true);
    expect(at('n_c').style.getPropertyValue('--wp-peer-color')).toBe('#f00');
  });

  it('重画是幂等的：没有冲突与同伴时清掉所有装饰和面板', () => {
    const data = { conflicts: [conflict()], peers: [peer()] } as { conflicts: CollabConflict[]; peers: Peer[] };
    const ctx = setup({ ...data, nodes: ['n_a', 'n_b', 'n_c'] });
    expect(ctx.root.querySelector('.wp-collab-panel')).not.toBeNull();

    data.conflicts = [];
    data.peers = [];
    ctx.state.conflicts = [];
    ctx.state.peers = [];
    ctx.layer.paint();

    expect(ctx.canvas.querySelector('.wp-collab-conflict')).toBeNull();
    expect(ctx.canvas.querySelector('.wp-collab-peer')).toBeNull();
    expect(ctx.root.querySelector('.wp-collab-panel')).toBeNull();
    ctx.layer.dispose();
  });

  it('「保留对方的」删掉我的节点；「都留着」只把条目移出列表', () => {
    const first = setup({ conflicts: [conflict()], nodes: ['n_a', 'n_b'] });
    const buttons = Array.from(first.root.querySelectorAll<HTMLButtonElement>('.wp-collab-btn'));
    expect(buttons.map((b) => b.textContent)).toEqual(['保留我的', '保留对方的', '都留着']);

    buttons[1]!.click();
    expect(first.removed).toEqual(['n_a']);

    // 「都留着」不删任何节点，只把冲突从表里摘掉（面板随之消失）
    const second = setup({ conflicts: [conflict()], nodes: ['n_a', 'n_b'] });
    second.root.querySelectorAll<HTMLButtonElement>('.wp-collab-btn')[2]!.click();
    expect(second.dismissed).toEqual(['c1']);
    expect(second.removed).toEqual([]);
    expect(second.root.querySelector('.wp-collab-panel')).toBeNull();
  });

  it('peer 指向的节点不在画布上（已删 / 换了页）时跳过，不留残影', () => {
    const { canvas } = setup({ peers: [peer({ nodeId: 'n_gone' })], nodes: ['n_c'] });
    expect(canvas.querySelector('.wp-collab-peer')).toBeNull();
    // 面板还是有人的，只是描述退化成纯名字
    const item = document.querySelector('.wp-collab-peers li');
    expect(item?.textContent).toContain('bob');
  });

  it('面板只在需要时重建：同一批数据重画不会重复插入', () => {
    const ctx = setup({ conflicts: [conflict()], peers: [peer({ nodeId: null })] });
    ctx.layer.paint();
    ctx.layer.paint();
    expect(ctx.root.querySelectorAll('.wp-collab-panel')).toHaveLength(1);
    ctx.layer.dispose();
  });

  it('dispose 之后 paint 不再改动 DOM', () => {
    const ctx = setup({ conflicts: [conflict()], nodes: ['n_a', 'n_b'] });
    ctx.layer.dispose();
    expect(ctx.root.querySelector('.wp-collab-panel')).toBeNull();
    ctx.layer.paint();
    expect(ctx.canvas.querySelector('.wp-collab-conflict')).toBeNull();
  });

  it('点按钮时回调的是当前数据（paint 之后的冲突列表），不是创建时快照', () => {
    const data = { conflicts: [conflict({ peer: 'carol' })] };
    const onClick = vi.fn();
    const root = document.createElement('div');
    const canvas = document.createElement('div');
    root.append(canvas);
    document.body.append(root);
    const layer = createCollabLayer({
      canvas: () => canvas,
      portal: () => root,
      t: (path, params) =>
        params ? Object.entries(params).reduce((acc, [k, v]) => acc.replace(`{${k}}`, String(v)), path) : path,
      conflicts: () => data.conflicts,
      resolveConflict: (id) => {
        onClick(id);
        return null;
      },
      dismissConflict: () => {},
      peers: () => [],
      removeNode: () => {},
      labelOf: (id) => id,
      selfId: () => 'alice'
    });
    expect(root.textContent).toContain('carol');
    root.querySelector<HTMLButtonElement>('.wp-collab-btn')!.click();
    expect(onClick).toHaveBeenCalledWith('c1');
    layer.dispose();
  });
});