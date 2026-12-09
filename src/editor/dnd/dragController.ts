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
  kind: 'fragment' | 'component' | 'node';
  fragmentId?: string;
  /** 组件块类型 id（`data-component`） */
  componentType?: string;
  nodeId?: string;
  /** 拖动时跟随光标的名称（缺省由节点标签 / 片段推导） */
  label?: string;
  /** 跟随光标的图标 HTML（片段卡片缩略图） */
  icon?: string;
}

export interface DragControllerOptions {
  canvas: HTMLElement;
  /** 拖拽视觉层（ghost / 尾迹 / 插入线）挂哪里；缺省 document.body，编辑器实例传自己的 portal */
  layer?: HTMLElement;
  /** 节点 id → 组名（片段取 group，其余为 "inline"） */
  groupOf: (nodeId: string) => string;
  pathOf: (nodeId: string) => string[] | null;
  findNode: (nodeId: string) => Node | null;
  /** 页面根节点：拖到画布空白处（最后一个元素下方）时落到根末尾 */
  rootInfo: () => { id: string; count: number };
  /** 已注册且允许拖拽的节点才能被拿起 */
  canDragNode?: (nodeId: string) => boolean;
  /** 已注册且声明 droppable 的容器才能接收落点 */
  canDropInto?: (nodeId: string) => boolean;
  onDrop: (payload: DragPayload, target: DropTarget) => void;
  onDragStateChange?: (active: boolean) => void;
}

const INDICATOR_ID = '__wp_drop_indicator';

/** 不能往里塞子节点的标签：命中它们时按“插到前后”处理 */
const LEAF_TAGS = new Set(['img', 'video', 'audio', 'input', 'textarea', 'select', 'button', 'br', 'hr', 'source', 'iframe', 'label']);

export class DragController {
  private payload: DragPayload | null = null;
  private indicator: HTMLElement | null = null;
  private highlight: HTMLElement | null = null;
  private ghost: HTMLElement | null = null;
  private dropTarget: DropTarget | null = null;
  private armed = false;
  private startX = 0;
  private startY = 0;
  private lastTrailAt = 0;

  constructor(private readonly options: DragControllerOptions) {
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onPointerCancel = this.onPointerCancel.bind(this);
  }

  start(event: PointerEvent, payload: DragPayload): void {
    if (payload.kind === 'node' && payload.nodeId && this.options.canDragNode && !this.options.canDragNode(payload.nodeId)) {
      return;
    }
    this.payload = payload;
    this.armed = false;
    this.startX = event.clientX;
    this.startY = event.clientY;
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
  }

  /** 拖拽视觉层：缺省挂 body（老行为），编辑器实例会传 portal */
  private layer(): HTMLElement {
    return this.options.layer ?? document.body;
  }

  /** 本实例画布内的节点元素；限定在 canvas 里找，同页两个编辑器不会互相命中 */
  private nodeEl(id: string): HTMLElement | null {
    const scope = this.options.canvas;
    const found = scope.querySelector<HTMLElement>(`[data-wp-id="${CSS.escape(id)}"]`);
    if (found) return found;
    // 画布外（片段库预览 / 页面缩略图）也可能带同一 id，兜底回退到文档级
    return document.querySelector<HTMLElement>(`[data-wp-id="${CSS.escape(id)}"]`);
  }

  /** 超过 4px 才算拖动，避免点击片段时光标闪一下拖拽态 */
  private arm(): void {
    if (this.armed) return;
    this.armed = true;
    document.body.classList.add('wp-is-dragging');
    this.ghost = document.createElement('div');
    this.ghost.className = 'wp-drag-ghost';
    const icon = document.createElement('span');
    icon.className = 'wp-drag-ghost-ico';
    icon.innerHTML = this.payload?.icon ?? '';
    const name = document.createElement('span');
    name.className = 'wp-drag-ghost-name';
    name.textContent = this.ghostLabel();
    this.ghost.append(icon, name);
    this.layer().append(this.ghost);
    this.options.onDragStateChange?.(true);
  }

  private ghostLabel(): string {
    if (this.payload?.label) return this.payload.label;
    if (this.payload?.kind === 'fragment' && this.payload.fragmentId) {
      return getFragment(this.payload.fragmentId)?.name ?? '片段';
    }
    if (this.payload?.nodeId) {
      const node = this.options.findNode(this.payload.nodeId);
      if (node?.kind === 'element') return node.tag;
      if (node?.kind === 'text') return '文本';
    }
    return '拖动';
  }

  /** 光标周围留一点呼吸感的轨迹点，快速移动时连成一条淡色尾迹 */
  private paintTrail(x: number, y: number): void {
    const now = performance.now();
    if (!this.armed || now - this.lastTrailAt < 45) return;
    this.lastTrailAt = now;
    const dot = document.createElement('span');
    dot.className = 'wp-drag-trail';
    dot.style.left = `${x - 3}px`;
    dot.style.top = `${y - 3}px`;
    this.layer().append(dot);
    window.setTimeout(() => dot.remove(), 520);
  }

  private elementAt(x: number, y: number): HTMLElement | null {
    const el = document.elementFromPoint(x, y);
    return el instanceof HTMLElement ? el.closest<HTMLElement>('[data-wp-id]') : null;
  }

  private onPointerMove(event: PointerEvent): void {
    if (!this.payload) return;
    if (!this.armed) {
      if (Math.hypot(event.clientX - this.startX, event.clientY - this.startY) < 4) return;
      this.arm();
    }
    if (this.ghost) this.ghost.style.transform = `translate3d(${event.clientX + 14}px, ${event.clientY + 12}px, 0)`;
    this.paintTrail(event.clientX, event.clientY);
    const hit = this.elementAt(event.clientX, event.clientY);
    const pointEl = document.elementFromPoint(event.clientX, event.clientY);
    const inCanvas = !!pointEl && (pointEl === this.options.canvas || this.options.canvas.contains(pointEl));
    // 页面最后一层的下沿：直接追加到页面根末尾。
    // 否则命中的是最后一个 section 内部的 div，会在 section 里再套一层，永远到不了页面最后。
    const root = this.options.rootInfo();
    if (inCanvas && root.count > 0) {
      const rootNode = this.options.findNode(root.id);
      const lastId = rootNode?.kind === 'text' ? undefined : rootNode?.children?.at(-1)?.id;
      const lastEl = lastId
        ? this.nodeEl(lastId)
        : null;
      if (lastEl) {
        const lastBox = lastEl.getBoundingClientRect();
        if (event.clientY > lastBox.bottom - Math.min(lastBox.height * 0.2, 40)) {
          this.dropTarget = { parentPath: [root.id], index: root.count };
          this.paintIndicator(this.options.canvas);
          return;
        }
      }
    }
    if (hit) {
      this.dropTarget = this.resolveTarget(hit, event.clientY);
      this.paintIndicator(hit);
    } else if (inCanvas) {
      // 画布空白处（最后一个元素下方的留白）：落到页面根末尾
      const root = this.options.rootInfo();
      this.dropTarget = { parentPath: [root.id], index: root.count };
      this.paintIndicator(this.options.canvas);
    } else {
      this.dropTarget = null;
      this.paintIndicator(null);
    }
  }

  /** 页面根永远可接收；其余节点必须已注册且 `droppable` */
  private canDropInto(nodeId: string): boolean {
    const root = this.options.rootInfo();
    if (nodeId === root.id) return true;
    return this.options.canDropInto ? this.options.canDropInto(nodeId) : true;
  }

  private parentIdOf(nodeId: string): string | null {
    const path = this.options.pathOf(nodeId);
    if (!path) return null;
    const segments = path.filter((segment) => !segment.startsWith('slot:'));
    return segments.length >= 2 ? segments[segments.length - 2] : null;
  }

  /**
   * 命中点向上找最近的「已注册且 droppable」容器。
   * 命中文本 / 图片 / 标题时不会往里塞，而是退到能接收子节点的父容器。
   */
  private nearestDroppable(nodeId: string): { id: string; path: string[] } | null {
    let current: string | null = nodeId;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      seen.add(current);
      const path = this.options.pathOf(current);
      if (!path) return null;
      if (this.canDropInto(current)) return { id: current, path };
      current = this.parentIdOf(current);
    }
    return null;
  }

  /** 根据指针在容器内的纵向位置计算插入下标（只认元素子节点） */
  private indexInContainer(containerId: string, host: HTMLElement, clientY: number): number {
    const node = this.options.findNode(containerId);
    const count = node && node.kind !== 'text' ? (node.children ?? []).length : 0;
    const kids = Array.from(host.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.wpId
    );
    if (!kids.length) return count;
    let index = 0;
    for (const kid of kids) {
      const box = kid.getBoundingClientRect();
      if (clientY > box.top + box.height / 2) index += 1;
    }
    return Math.min(index, count);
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

    // 拖动页面根下的整段：只按根的兄弟顺序重排，不钻进别的 section 内部
    if (this.payload?.kind === 'node' && this.payload.nodeId) {
      const root = this.options.rootInfo();
      const rootNode = this.options.findNode(root.id);
      const rootKids = rootNode && rootNode.kind !== 'text' ? (rootNode.children ?? []).filter((child) => child.kind !== 'text') : [];
      const rootIndex = rootKids.findIndex((child) => child.id === this.payload!.nodeId);
      if (rootIndex >= 0) {
        const hitRoot = rootKids.find((child) => {
          const el = this.nodeEl(child.id);
          return !!el && el.contains(hit);
        });
        if (!hitRoot || hitRoot.id === this.payload.nodeId) return null;
        const targetIndex = rootKids.findIndex((child) => child.id === hitRoot.id);
        return { parentPath: [root.id], index: targetIndex + (insertAfter ? 1 : 0) };
      }
    }

    // 拖节点时，指针还在自己的子树里：不产生落点，避免把节点挪进自身
    if (this.payload?.kind === 'node' && this.payload.nodeId && path.includes(this.payload.nodeId)) return null;

    // 只有注册过、声明了 droppable 的组件能接收落点；命中叶子时退到最近的可接收容器
    const host = this.nearestDroppable(nodeId);
    if (!host) return null;

    if (host.id !== nodeId) {
      const hostEl =
        this.nodeEl(host.id) ??
        (host.id === this.options.rootInfo().id ? this.options.canvas : null);
      if (!hostEl) return null;
      return { parentPath: host.path, index: this.indexInContainer(host.id, hostEl, clientY) };
    }

    // 片段实例：优先落到 slot；没有可用 slot 时按兄弟位置插入
    if (node.fragment && this.canDropInto(nodeId)) {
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
      const sibling = this.siblingTarget(nodeId, path, insertAfter);
      if (sibling && this.canDropInto(sibling.parentPath.at(-1)!)) return sibling;
      return { parentPath: path, index: 0 };
    }

    // 靠近上下边缘时按兄弟插到前/后，落在中间才进容器内部。
    // 这样把块拖到页面最底部（最后一段的下沿）是追加到它后面，而不是塞进它里面。
    const edge = Math.min(rect.height * 0.2, 36);
    if (clientY < rect.top + edge || clientY > rect.bottom - edge) {
      const sibling = this.siblingTarget(nodeId, path, insertAfter);
      if (sibling && this.canDropInto(sibling.parentPath.at(-1)!)) return sibling;
    }

    // 容器：按子元素中点决定插到第几个兄弟之前，支持“插到任意两个子元素之间”
    return { parentPath: path, index: this.indexInContainer(nodeId, hit, clientY) };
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

  /** 落点所在容器：跳过 slot 段，取最近的真实节点元素 */
  private parentElement(hit: HTMLElement, target: DropTarget): HTMLElement {
    const segments = target.parentPath.filter((segment) => !segment.startsWith('slot:'));
    const id = segments.at(-1);
    if (id) {
      const el = this.nodeEl(id);
      if (el) return el;
    }
    return hit;
  }

  private paintIndicator(hit: HTMLElement | null): void {
    this.indicator?.remove();
    this.indicator = null;
    this.highlight?.remove();
    this.highlight = null;
    const target = this.dropTarget;
    if (!hit || !target) return;

    const parentEl = this.parentElement(hit, target);
    const box = parentEl.getBoundingClientRect();

    // 目标层高亮：整块容器描边 + 左上角标签（像 GrapesJS 的 drop 目标提示）
    const halo = document.createElement('div');
    halo.className = 'wp-drop-highlight';
    halo.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;`;
    const tag = document.createElement('span');
    tag.className = 'wp-drop-tag';
    const tagName = parentEl === this.options.canvas ? 'page' : parentEl.tagName ? parentEl.tagName.toLowerCase() : 'div';
    tag.textContent = target.slot ? `${tagName} · ${target.slot}` : tagName;
    halo.append(tag);
    this.layer().append(halo);
    this.highlight = halo;

    // 插入位置：容器内有子元素时画在两个兄弟之间，空容器贴顶部
    const kids = Array.from(parentEl.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.wpId
    );
    let y = box.top + 6;
    if (kids.length > 0) {
      const index = Math.max(0, Math.min(target.index, kids.length));
      y = index < kids.length ? kids[index].getBoundingClientRect().top : kids[kids.length - 1].getBoundingClientRect().bottom;
    } else if (target.index > 0) {
      y = box.bottom - 6;
    }

    const line = document.createElement('div');
    line.id = INDICATOR_ID;
    line.className = 'wp-drop-line';
    line.style.cssText = `left:${box.left + 6}px;width:${Math.max(0, box.width - 12)}px;top:${y}px;`;
    const start = document.createElement('span');
    start.className = 'wp-drop-dot';
    const end = document.createElement('span');
    end.className = 'wp-drop-dot wp-drop-dot--end';
    line.append(start, end);
    this.layer().append(line);
    this.indicator = line;
  }

  private onPointerUp(): void {
    const payload = this.armed ? this.payload : null;
    const target = this.dropTarget;
    this.cleanup();
    if (payload && target) this.options.onDrop(payload, target);
  }

  private onPointerCancel(): void {
    this.cleanup();
  }

  private cleanup(): void {
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    const wasArmed = this.armed;
    this.payload = null;
    this.dropTarget = null;
    this.armed = false;
    this.indicator?.remove();
    this.indicator = null;
    this.highlight?.remove();
    this.highlight = null;
    this.ghost?.remove();
    this.ghost = null;
    document.body.classList.remove('wp-is-dragging');
    if (wasArmed) this.options.onDragStateChange?.(false);
  }

  dispose(): void {
    this.cleanup();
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
