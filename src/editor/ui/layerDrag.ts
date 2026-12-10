/**
 * 图层树里的排序：行内「上移 / 下移」按钮 + 拖到任意节点。
 *
 * 拖拽不复制画布那套几何：这里落点由**行**决定——行的上 30% 是「插到它前面」，
 * 下 30% 是「插到它后面」，中间是「放进它里面」。不限制父子同级：前 / 后跟随
 * 目标行的父级（可能是另一层），里面要求目标是能收子节点的容器（页面根永远可以）。
 * 往自己的子树里放一律拒绝——模型错了视图救不回来。
 *
 * 这里只算落点、只画临时标记，写模型交给 `port.move()`，由编排层发一次 move 提交，
 * 所以撤销 / 协作广播 / 渲染都还是原来那一条路。
 *
 * 下标口径与 `dnd/dragController.ts` 一致：`index` 是「插到第 N 个兄弟之前」，
 * 同一列表里往下移时由编排层减 1（元素已经先被摘走）。
 */
import { getFragment } from '../fragments/registry';
import type { ElementNode, Node } from '../model/types';

export type LayerDropZone = 'before' | 'after' | 'inside';

export interface LayerDropTarget {
  parentPath: string[];
  index: number;
  slot?: string;
}

export interface LayerOrderPort {
  nodeOf(id: string): Node | null;
  pathOf(id: string): string[] | null;
  locationOf(id: string): { parentId: string; slot?: string; index: number } | null;
  /** 同级数量（首尾边界判断用）；不在树上给 null */
  siblingCount(id: string): number | null;
  /** 该节点能不能接收子节点（页面根永远可以） */
  isDroppable(id: string): boolean;
  /** 真正落一次 move；`target.index` 的口径同 `LayerDropTarget` */
  move(nodeId: string, target: LayerDropTarget): void;
}

/** 上移 / 下移一档；已经在头尾就什么都不做（不产生空提交） */
export function nudgeLayer(port: LayerOrderPort, nodeId: string, delta: number): void {
  const location = port.locationOf(nodeId);
  const count = port.siblingCount(nodeId);
  if (!location || count === null) return;
  const next = location.index + delta;
  if (next < 0 || next >= count) return;
  const parentPath = port.pathOf(location.parentId);
  if (!parentPath) return;
  // 往下移时元素先被摘走，落点要写成「第 next+1 个之前」
  port.move(nodeId, { parentPath, index: delta > 0 ? next + 1 : next, slot: location.slot });
}

/** 行内纵向位置 → 三种落点：上边插前面、下边插后面、中间放进去 */
export function layerDropZone(rect: { top: number; height: number }, clientY: number): LayerDropZone {
  const ratio = (clientY - rect.top) / Math.max(rect.height, 1);
  if (ratio < 0.3) return 'before';
  if (ratio > 0.7) return 'after';
  return 'inside';
}

/** 把「拖哪个节点、放到谁的哪个位置」翻译成模型落点；放不了给 null */
export function resolveLayerDrop(
  port: LayerOrderPort,
  draggedId: string,
  targetId: string,
  zone: LayerDropZone
): LayerDropTarget | null {
  if (!draggedId || draggedId === targetId) return null;
  // 目标是自己的子孙：拖进去会让子树脱离文档（自己的路径上出现被拖节点）
  if (port.pathOf(targetId)?.includes(draggedId)) return null;

  if (zone === 'inside') {
    const node = port.nodeOf(targetId);
    if (!node || node.kind !== 'element' || !port.isDroppable(targetId)) return null;
    const path = port.pathOf(targetId) ?? [targetId];
    const slot = freeSlotName(node);
    if (slot) {
      return { parentPath: [...path, `slot:${slot}`], index: (node.slots?.[slot] ?? []).length, slot };
    }
    return { parentPath: path, index: (node.children ?? []).length };
  }

  const location = port.locationOf(targetId);
  if (!location || !port.isDroppable(location.parentId)) return null;
  const parentPath = port.pathOf(location.parentId);
  if (!parentPath) return null;
  return { parentPath, index: location.index + (zone === 'after' ? 1 : 0), slot: location.slot };
}

/**
 * 片段容器里还有空位就落进 slot（画布拖拽也是这个口径：节点按 `inline` 分组试）。
 * 没空位再退回 children 末尾。
 */
function freeSlotName(node: ElementNode): string | null {
  if (!node.fragment) return null;
  const fragment = getFragment(node.fragment.id);
  if (!fragment) return null;
  for (const spec of fragment.slots) {
    const allowed = spec.allowedGroups.length === 0 || spec.allowedGroups.includes('inline');
    const used = (node.slots?.[spec.name] ?? []).length;
    if (allowed && used < spec.maxItems) return spec.name;
  }
  return null;
}

/** 面板侧要的两件事：这个落点收不收、收下之后写哪 */
export interface LayerDragHost {
  canDrop(draggedId: string, targetId: string, zone: LayerDropZone): boolean;
  drop(draggedId: string, targetId: string, zone: LayerDropZone): void;
}

const MARKS = ['is-drop-before', 'is-drop-after', 'is-drop-inside', 'is-drop-no'];
const EDGE = 28;

/**
 * 图层行上的指针拖拽：按住行尾的拖拽把手起拖，松手落到指针下的那行。
 * 返回解绑函数（View 把它登记进 teardown 栈，面板重绘时不会累积监听）。
 */
export function bindLayerDrag(root: HTMLElement, host: LayerDragHost): () => void {
  let dragged: string | null = null;
  let row: HTMLElement | null = null;
  let zone: LayerDropZone | null = null;
  let ghost: HTMLElement | null = null;
  let scroller: HTMLElement | null = null;

  const paint = (): void => {
    root.querySelectorAll<HTMLElement>(`.${MARKS.join(',.')}`).forEach((el) => el.classList.remove(...MARKS));
    if (!row || !zone || !dragged) return;
    const id = row.dataset.layerRow;
    if (!id) return;
    row.classList.add(host.canDrop(dragged, id, zone) ? `is-drop-${zone}` : 'is-drop-no');
  };

  const track = (event: PointerEvent): void => {
    if (!dragged) return;
    if (ghost) {
      ghost.style.left = `${event.clientX}px`;
      ghost.style.top = `${event.clientY}px`;
    }
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.wp-layer-row');
    const nextRow = hit && root.contains(hit) ? hit : null;
    const nextZone = nextRow ? layerDropZone(nextRow.getBoundingClientRect(), event.clientY) : null;
    if (nextRow !== row || nextZone !== zone) {
      row = nextRow;
      zone = nextRow ? nextZone : null;
      paint();
    }
    autoScroll(event.clientY);
  };

  const autoScroll = (clientY: number): void => {
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    if (clientY < rect.top + EDGE) scroller.scrollTop -= 10;
    else if (clientY > rect.bottom - EDGE) scroller.scrollTop += 10;
  };

  const finish = (commit: boolean): void => {
    document.removeEventListener('pointermove', track);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onCancel);
    document.removeEventListener('keydown', onKey);
    const id = row?.dataset.layerRow ?? null;
    if (commit && dragged && id && zone) host.drop(dragged, id, zone);
    ghost?.remove();
    ghost = null;
    dragged = null;
    row = null;
    zone = null;
    scroller = null;
    document.body.classList.remove('wp-layer-sorting');
    root.querySelectorAll<HTMLElement>(`.${MARKS.join(',.')}`).forEach((el) => el.classList.remove(...MARKS));
  };

  const onUp = (): void => finish(true);
  const onCancel = (): void => finish(false);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') finish(false);
  };

  const onDown = (event: PointerEvent): void => {
    const grip = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-layer-grip]');
    const id = grip?.dataset.layerGrip;
    if (!grip || !id) return;
    event.preventDefault();
    dragged = id;
    ghost = document.createElement('div');
    ghost.className = 'wp-layer-ghost';
    ghost.textContent = grip.closest('.wp-layer-row')?.querySelector('.wp-layer-name')?.textContent?.trim() || '图层';
    ghost.style.left = `${event.clientX}px`;
    ghost.style.top = `${event.clientY}px`;
    document.body.append(ghost);
    document.body.classList.add('wp-layer-sorting');
    scroller = scrollParent(grip);
    document.addEventListener('pointermove', track);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('keydown', onKey);
  };

  // 捕获阶段监听：行本身是 button，按下时先别让它抢焦点
  root.addEventListener('pointerdown', onDown, true);
  return () => {
    finish(false);
    root.removeEventListener('pointerdown', onDown, true);
  };
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}