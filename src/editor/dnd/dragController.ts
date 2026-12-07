/**
 * 拖拽（§5.6 落点规则）：Pointer Events 自研，支持
 * - 片段库 → 画布（按落点上下半区决定插入位置）
 * - 片段实例 slot：组名匹配 allowedGroups、受 maxItems 限制
 * - 画布内节点移动（Alt 拖动整块）
 */
import { getFragment } from '../fragments/registry';
import type { ElementNode, Node } from '../model/types';

export interface DropTarget {
  /** 目标容器节点的 id 链 */
  parentPath: string[];
  index: number;
  /** 片段 slot 名（落到片段实例内部时） */
  slot?: string;
}

export interface DragPayload {
  kind: 'fragment' | 'node';
  fragmentId?: string;
  nodeId?: string;
}

export interface DragControllerOptions {
  canvas: HTMLElement;
  /** 节点 id → 组名（片段取 group，其余为 "inline"） */
  groupOf: (nodeId: string) => string;
  pathOf: (nodeId: string) => string[] | null;
  findNode: (nodeId: string) => Node | null;
  onDrop: (payload: DragPayload, target: DropTarget) => void;
  onDragStateChange?: (active: boolean) => void;
}

const INDICATOR_ID = '__wp_drop_indicator';

/** 不能往里塞子节点的标签：命中它们时按“插到前后”处理 */
const LEAF_TAGS = new Set(['img', 'video', 'audio', 'input', 'textarea', 'select', 'button', 'br', 'hr', 'source', 'iframe', 'label']);

export class DragController {
  private payload: DragPayload | null = null;
  private indicator: HTMLElement | null = null;
  private dropTarget: DropTarget | null = null;

  constructor(private readonly options: DragControllerOptions) {
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
  }

  start(event: PointerEvent, payload: DragPayload): void {
    this.payload = payload;
    this.options.onDragStateChange?.(true);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.onPointerMove(event);
  }

  private elementAt(x: number, y: number): HTMLElement | null {
    const el = document.elementFromPoint(x, y);
    return el instanceof HTMLElement ? el.closest<HTMLElement>('[data-wp-id]') : null;
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.payload) return;
    const hit = this.elementAt(event.clientX, event.clientY);
    this.dropTarget = hit ? this.resolveTarget(hit, event.clientY) : null;
    this.paintIndicator(hit);
  }

  /** 计算容器 + 插入下标；落到片段实例的 slot 时校验组名与容量 */
  private resolveTarget(hit: HTMLElement, clientY: number): DropTarget | null {
    const nodeId = hit.dataset.wpId!;
    const node = this.options.findNode(nodeId);
    if (!node || node.kind === 'text') return null;
    const path = this.options.pathOf(nodeId);
    if (!path) return null;
    const rect = hit.getBoundingClientRect();
    const insertAfter = clientY > rect.top + rect.height / 2;

    // 片段实例：优先落到 slot；没有可用 slot 时按兄弟位置插入
    if (node.fragment) {
      const fragment = getFragment(node.fragment.id);
      const group = this.payload?.kind === 'fragment' && this.payload.fragmentId
        ? getFragment(this.payload.fragmentId)?.group ?? 'inline'
        : 'inline';
      const slot = fragment?.slots.find((spec) => {
        const allowed = spec.allowedGroups.length === 0 || spec.allowedGroups.includes(group);
        const used = (node.slots?.[spec.name] ?? []).length;
        return allowed && used < spec.maxItems;
      });
      if (slot) {
        return { parentPath: path, index: (node.slots?.[slot.name] ?? []).length, slot: slot.name };
      }
      return this.siblingTarget(nodeId, path, insertAfter);
    }

    // 惰性子树（rawHtml）、纯文本容器、叶子节点：落在上半区/下半区 = 插到它前面/后面
    const hasElementChildren = (node.children ?? []).some((child) => child.kind !== 'text');
    if (node.children === null || !hasElementChildren) {
      const emptyContainer = node.children?.length === 0 && !LEAF_TAGS.has(node.tag);
      if (emptyContainer) return { parentPath: path, index: 0 };
      return this.siblingTarget(nodeId, path, insertAfter) ?? { parentPath: path, index: 0 };
    }

    // 容器：按子元素中点决定插到第几个兄弟之前，支持“插到任意两个子元素之间”
    const kids = Array.from(hit.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.wpId
    );
    if (kids.length === 0) return { parentPath: path, index: insertAfter ? node.children.length : 0 };
    let index = 0;
    for (const kid of kids) {
      const box = kid.getBoundingClientRect();
      if (clientY > box.top + box.height / 2) index += 1;
    }
    return { parentPath: path, index };
  }

  /** 作为兄弟节点插到目标前/后 */
  private siblingTarget(nodeId: string, path: string[], insertAfter: boolean): DropTarget | null {
    const slotSegment = path.at(-2);
    const parentPath = slotSegment && slotSegment.startsWith('slot:') ? path.slice(0, -2) : path.slice(0, -1);
    const slot = slotSegment && slotSegment.startsWith('slot:') ? slotSegment.slice(5) : undefined;
    const parentId = parentPath.at(-1);
    if (!parentId) return null;
    const parent = this.options.findNode(parentId);
    if (!parent || parent.kind === 'text') return null;
    const list = slot ? parent.slots?.[slot] ?? [] : parent.children ?? [];
    const index = list.findIndex((child) => child.id === nodeId);
    if (index < 0) return null;
    return { parentPath, index: index + (insertAfter ? 1 : 0), slot };
  }

  private paintIndicator(hit: HTMLElement | null): void {
    this.indicator?.remove();
    const target = this.dropTarget;
    if (!hit || !target) return;
    let box = hit.getBoundingClientRect();
    let y = box.top + box.height / 2;

    // 插到容器内部/两个兄弟之间时，把线画在真正落点上
    const parentId = target.parentPath.at(-1);
    if (parentId && parentId !== hit.dataset.wpId) {
      const parentEl = document.querySelector<HTMLElement>(`[data-wp-id="${CSS.escape(parentId)}"]`);
      const kids = parentEl
        ? Array.from(parentEl.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.wpId)
        : [];
      if (parentEl && kids.length > 0) {
        const index = Math.max(0, Math.min(target.index, kids.length));
        box = parentEl.getBoundingClientRect();
        y = index < kids.length ? kids[index].getBoundingClientRect().top : kids[kids.length - 1].getBoundingClientRect().bottom;
      }
    }

    const line = document.createElement('div');
    line.id = INDICATOR_ID;
    line.style.cssText = `position:fixed;left:${box.left + 4}px;width:${Math.max(0, box.width - 8)}px;height:2px;background:#0d9488;z-index:9999;pointer-events:none;border-radius:2px;box-shadow:0 0 0 1px rgba(13,148,136,.25);`;
    line.style.top = `${y}px`;
    document.body.append(line);
    this.indicator = line;
  }

  private onPointerUp(): void {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    const payload = this.payload;
    const target = this.dropTarget;
    this.payload = null;
    this.dropTarget = null;
    this.indicator?.remove();
    this.indicator = null;
    this.options.onDragStateChange?.(false);
    if (payload && target) this.options.onDrop(payload, target);
  }

  dispose(): void {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.indicator?.remove();
  }
}

/** 判断一个节点是否可以被放进某容器的 slot（导出给 UI 做候选提示） */
export function canDropIntoSlot(container: ElementNode, slotName: string, group: string): boolean {
  const fragment = container.fragment ? getFragment(container.fragment.id) : null;
  const spec = fragment?.slots.find((item) => item.name === slotName);
  if (!spec) return false;
  const allowed = spec.allowedGroups.length === 0 || spec.allowedGroups.includes(group);
  const used = (container.slots?.[slotName] ?? []).length;
  return allowed && used < spec.maxItems;
}
