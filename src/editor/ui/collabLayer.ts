/**
 * 协作可视化：**冲突提示**与**协作者高亮**（画布 + 右侧小面板）。
 *
 * 为什么单独一个模块：`app.ts` 每加一行都要动行数预算，而这里的逻辑是纯 DOM 投影
 * （读 `ConflictTracker` / `PresenceChannel` 的数据，往画布节点上挂类名、往面板里塞列表）。
 * 编辑器只负责在「渲染完 / 冲突变了 / 有人上线」时调一次 `paint()`。
 *
 * ## 两种高亮用不同的视觉语言
 *
 * - **冲突**：橙色虚线框 + 面板里一条带「保留我的 / 保留对方 / 都留着」的条目。
 *   虚线是「需要你决定」，与选中态的实线（已选中）区分开；
 * - **协作者**：对方颜色（`--wp-peer-color`）的虚线框，越浅越好——它是环境信息，不是任务。
 *
 * ## 为什么不在画布里绝对定位头像 / 光标
 *
 * 节点是用户排版的产物，往里塞绝对定位元素会改 `:where()` 特异性、影响导出与测量。
 * 所以画布只加 outline（不影响布局），文字信息放在面板里。真要做像素级光标，
 * 应该叠一层独立 overlay 按 `getBoundingClientRect` 画，那是宿主自己的渲染层。
 */
import type { CollabConflict } from '../collab/conflicts';
import type { Peer } from '../collab/presence';

export interface CollabLayerHost {
  canvas(): HTMLElement | null;
  /** 面板挂载点（编辑器根节点） */
  portal(): HTMLElement | null;
  t(path: string, params?: Record<string, string | number>): string;
  conflicts(): CollabConflict[];
  /** 解决一条冲突：返回「该删掉的节点 id」（null = 这条已经不在表里） */
  resolveConflict(id: string, keep: 'mine' | 'theirs'): string | null;
  /** 两边都留着：只从冲突表里移除 */
  dismissConflict(id: string): void;
  peers(): Peer[];
  /** 删除节点：走编辑器 API，进撤销栈、能同步给协作者 */
  removeNode(id: string): void;
  /** 拿到某个节点的可读名字（`<h2> · 「标题…」`）；找不到就返回 id 尾段 */
  labelOf(id: string): string;
  /** 本地自己的 id，用来区分「我的」与「对方的」 */
  selfId(): string;
}

export interface CollabLayer {
  /** 重挂类名、重画面板（幂等，可以随手调） */
  paint(): void;
  dispose(): void;
}

const CONFLICT_CLASS = 'wp-collab-conflict';
const PEER_CLASS = 'wp-collab-peer';

export function createCollabLayer(host: CollabLayerHost): CollabLayer {
  let disposed = false;

  const clearCanvas = (): void => {
    const canvas = host.canvas();
    if (!canvas) return;
    for (const el of Array.from(canvas.querySelectorAll<HTMLElement>(`.${CONFLICT_CLASS}, .${PEER_CLASS}`))) {
      el.classList.remove(CONFLICT_CLASS, PEER_CLASS);
      el.style.removeProperty('--wp-peer-color');
    }
  };

  const nodeEl = (id: string): HTMLElement | null => {
    const canvas = host.canvas();
    if (!canvas) return null;
    // id 来自我们自己的内核（`n_` 前缀 + 字母数字），不需要转义也安全
    return canvas.querySelector<HTMLElement>(`[data-wp-id="${id}"]`);
  };

  const paintCanvas = (): void => {
    clearCanvas();
    for (const conflict of host.conflicts()) {
      nodeEl(conflict.mine)?.classList.add(CONFLICT_CLASS);
      nodeEl(conflict.theirs)?.classList.add(CONFLICT_CLASS);
    }
    for (const peer of host.peers()) {
      if (!peer.nodeId) continue;
      const el = nodeEl(peer.nodeId);
      if (!el) continue;
      el.classList.add(PEER_CLASS);
      el.style.setProperty('--wp-peer-color', peer.color);
    }
  };

  const button = (text: string, onClick: () => void, primary = false): HTMLButtonElement => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = primary ? 'wp-collab-btn wp-collab-btn-primary' : 'wp-collab-btn';
    el.textContent = text;
    el.addEventListener('click', onClick);
    return el;
  };

  const paintPanel = (): void => {
    const portal = host.portal();
    if (!portal) return;
    const conflicts = host.conflicts();
    const peers = host.peers();
    const existing = portal.querySelector<HTMLElement>('.wp-collab-panel');

    if (conflicts.length === 0 && peers.length === 0) {
      existing?.remove();
      return;
    }

    const panel = existing ?? document.createElement('section');
    panel.className = 'wp-collab-panel';
    panel.setAttribute('role', 'status');
    panel.setAttribute('aria-live', 'polite');
    panel.replaceChildren();

    const title = document.createElement('header');
    title.textContent = host.t('协作');
    panel.append(title);

    if (conflicts.length > 0) {
      const list = document.createElement('ul');
      list.className = 'wp-collab-conflicts';
      for (const conflict of conflicts) {
        const item = document.createElement('li');
        const text = document.createElement('p');
        text.className = 'wp-collab-text';
        text.textContent = host.t('{peer} 也在同一位置插入了内容', { peer: conflict.peer });
        const actions = document.createElement('div');
        actions.className = 'wp-collab-actions';
        actions.append(
          button(host.t('保留我的'), () => resolve(conflict, 'mine'), true),
          button(host.t('保留对方的'), () => resolve(conflict, 'theirs')),
          button(host.t('都留着'), () => {
            host.dismissConflict(conflict.id);
            paint();
          })
        );
        item.append(text, actions);
        list.append(item);
      }
      panel.append(list);
    }

    if (peers.length > 0) {
      const list = document.createElement('ul');
      list.className = 'wp-collab-peers';
      for (const peer of peers) {
        const item = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'wp-collab-dot';
        dot.style.setProperty('--wp-peer-color', peer.color);
        const name = document.createElement('span');
        name.textContent = peer.nodeId
          ? host.t('{name} 正在编辑「{node}」', { name: peer.label, node: host.labelOf(peer.nodeId) })
          : host.t('{name} 在线', { name: peer.label });
        item.append(dot, name);
        list.append(item);
      }
      panel.append(list);
    }

    if (!existing) portal.append(panel);
  };

  const resolve = (conflict: CollabConflict, keep: 'mine' | 'theirs'): void => {
    const victim = host.resolveConflict(conflict.id, keep);
    if (victim) host.removeNode(victim);
    paint();
  };

  const paint = (): void => {
    if (disposed) return;
    paintCanvas();
    paintPanel();
  };

  paint();
  return {
    paint,
    dispose() {
      disposed = true;
      clearCanvas();
      host.portal()?.querySelector('.wp-collab-panel')?.remove();
    }
  };
}