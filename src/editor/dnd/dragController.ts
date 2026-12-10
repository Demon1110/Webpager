/**
 * 拖拽（落点 / 视觉 / 取消）。
 *
 * ## 三条规则决定落点
 *
 * 1. **命中的节点是容器、且指针在它中间** → 放进它里面，下标按子元素的「缝隙距离」算
 *    （`dropGeometry.nearestGap`，横排竖排都对）；
 * 2. **指针贴着某个节点的边缘带（尺寸的 30%，下限 12px）** → 插到它前面 / 后面，而不是塞进去；
 * 3. **落在画布空白处或最后一个元素下方** → 追加到页面末尾。
 *
 * 旧实现还有一条「页面根下的整段只能和同级互换，不许钻进别的 section」的特例：
 * 它让「把卡片拖进另一栏」做不到，还让规则分裂成两套。这里删掉，统一走上面前三条。
 *
 * ## 视觉只建一次
 *
 * 旧实现每次 `pointermove` 都 `remove()` + `createElement()` 三个浮层，动画根本挂不住，
 * 快速拖动时会明显掉帧、闪烁。现在进入拖拽态时建一次元素，之后只改 `style`。
 *
 * ## 一定会结束
 *
 * 松手、`pointercancel`、Esc、窗口失焦都会收场；位置用 `requestAnimationFrame` 节流，
 * 指针停在画布边缘时按距离自动滚动 `.wp-stage-scroll`。
 */
import { getFragment } from '../fragments/registry';
import type { ElementNode, Node } from '../model/types';
import { cssEscape } from '../util/escape';
import { DropOverlay, type DropFrame } from './dropOverlay';
import {
  containsPoint,
  detectAxis,
  edgeBand,
  nearestGap,
  type Box
} from './dropGeometry';

export interface DropTarget {
  /** 目标容器节点的 id 链 */
  parentPath: string[];
  index: number;
  /** 片段 slot 名（落到片段实例内部时） */
  slot?: string;
}

/** 落点（去掉 path 细节后的形态），插件自定义拖拽用它 */
export interface DropSpot {
  parentId: string;
  index: number;
  slot?: string;
}

export interface DragPayload {
  kind: 'fragment' | 'component' | 'node' | 'custom';
  fragmentId?: string;
  /** 组件块类型 id（`data-component`） */
  componentType?: string;
  nodeId?: string;
  /** 拖动时跟随光标的名称（缺省由节点标签 / 片段推导） */
  label?: string;
  /** 跟随光标的图标 HTML（片段卡片缩略图） */
  icon?: string;
  /**
   * `kind: 'custom'`：插件自带内容（例如图标面板拖一个 SVG 进来）。
   * 落点时由发起方自己写模型，编辑器只负责算位置。
   */
  onDrop?: (spot: DropSpot) => void;
}

export interface DragControllerOptions {
  canvas: HTMLElement;
  /** 拖拽视觉层（ghost / 插入线）挂哪里；缺省 document.body，编辑器实例传自己的 portal */
  layer?: HTMLElement;
  /** 自动滚动用的滚动容器（`.wp-stage-scroll`） */
  scrollEl?: () => HTMLElement | null;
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
  /** 取消（Esc / 失焦 / 松在画布外）；宿主可以据此提示一句 */
  onCancel?: (reason: 'escape' | 'blur' | 'outside') => void;
}

const SOURCE_CLASS = 'is-drag-source';
const ARM_PX = 4;

/** 不能往里塞子节点的标签：命中它们时按「插到前后」处理 */
const LEAF_TAGS = new Set(['img', 'video', 'audio', 'input', 'textarea', 'select', 'button', 'br', 'hr', 'source', 'iframe', 'label']);

export class DragController {
  private payload: DragPayload | null = null;
  private phase: 'idle' | 'pending' | 'dragging' = 'idle';
  private startX = 0;
  private startY = 0;
  private pointer = { x: 0, y: 0 };
  private frame: DropFrame = { halo: null, line: null, label: '' };
  private raf = 0;
  private scrollRaf = 0;
  private sourceEl: HTMLElement | null = null;
  private readonly overlay: DropOverlay;

  constructor(private readonly options: DragControllerOptions) {
    this.overlay = new DropOverlay(() => this.layer());
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);
    this.onPointerCancel = this.onPointerCancel.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onBlur = this.onBlur.bind(this);
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  start(event: PointerEvent, payload: DragPayload): void {
    if (payload.kind === 'node' && payload.nodeId && this.options.canDragNode && !this.options.canDragNode(payload.nodeId)) {
      return;
    }
    // 上一次没结束就被新一次打断：先把旧壳收掉，避免残留 ghost
    if (this.phase !== 'idle') this.finish();
    this.payload = payload;
    this.phase = 'pending';
    this.startX = event.clientX;
    this.startY = event.clientY;
    this.pointer = { x: event.clientX, y: event.clientY };
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    this.finish();
  }

  // ---------- 事件 ----------

  private onPointerMove(event: PointerEvent): void {
    if (this.phase === 'idle') return;
    if (this.phase === 'pending') {
      if (Math.hypot(event.clientX - this.startX, event.clientY - this.startY) < ARM_PX) return;
      this.arm();
    }
    this.pointer = { x: event.clientX, y: event.clientY };
    this.overlay.follow(this.pointer.x, this.pointer.y);
    this.schedule();
    // 拖动中禁掉文本选择与页面滚动，触屏上尤其明显
    if (event.cancelable) event.preventDefault();
  }

  private onPointerUp(event: PointerEvent): void {
    if (this.phase === 'idle') return;
    // 松手前最后算一次：快速甩动时最后一次 move 可能还没进 rAF
    this.pointer = { x: event.clientX, y: event.clientY };
    const frame = this.computeFrame();
    const target = frame.target;
    const payload = this.payload;
    const armed = this.phase === 'dragging';
    this.finish();
    if (!armed || !payload) return;
    if (target) this.options.onDrop(payload, target);
    else this.options.onCancel?.('outside');
  }

  private onPointerCancel(): void {
    this.finish();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.finish();
    this.options.onCancel?.('escape');
  }

  private onBlur(): void {
    if (this.phase === 'idle') return;
    this.finish();
    this.options.onCancel?.('blur');
  }

  // ---------- 生命周期 ----------

  private arm(): void {
    this.phase = 'dragging';
    document.body.classList.add('wp-is-dragging');
    this.sourceEl = this.payload?.nodeId ? this.nodeEl(this.payload.nodeId) : null;
    this.sourceEl?.classList.add(SOURCE_CLASS);
    this.overlay.mount(this.ghostLabel(), this.payload?.icon);
    this.overlay.follow(this.pointer.x, this.pointer.y);
    this.options.onDragStateChange?.(true);
    this.schedule();
  }

  private finish(): void {
    if (this.phase === 'idle') return;
    const wasDragging = this.phase === 'dragging';
    this.phase = 'idle';
    this.payload = null;
    this.frame = { halo: null, line: null, label: '' };
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('blur', this.onBlur);
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.scrollRaf) cancelAnimationFrame(this.scrollRaf);
    this.raf = 0;
    this.scrollRaf = 0;
    this.overlay.dispose();
    this.sourceEl?.classList.remove(SOURCE_CLASS);
    this.sourceEl = null;
    document.body.classList.remove('wp-is-dragging');
    if (wasDragging) this.options.onDragStateChange?.(false);
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.phase !== 'dragging') return;
      this.frame = this.computeFrame();
      this.overlay.update(this.frame);
      this.autoScroll();
    });
  }

  // ---------- 几何 ----------

  private layer(): HTMLElement {
    return this.options.layer ?? document.body;
  }

  /** 本实例画布内的节点元素；限定在 canvas 里找，同页两个编辑器不会互相命中 */
  private nodeEl(id: string): HTMLElement | null {
    const scope = this.options.canvas;
    return scope.querySelector<HTMLElement>(`[data-wp-id="${cssEscape(id)}"]`);
  }

  private parentIdOf(nodeId: string): string | null {
    const path = this.options.pathOf(nodeId);
    if (!path) return null;
    const segments = path.filter((segment) => !segment.startsWith('slot:'));
    return segments.length >= 2 ? segments[segments.length - 2] : null;
  }

  private listOf(containerId: string, slot?: string): Node[] {
    const node = this.options.findNode(containerId);
    if (!node || node.kind === 'text') return [];
    if (slot) return node.slots?.[slot] ?? [];
    return node.children ?? [];
  }

  /** DOM 里真正渲染出来的子元素（文本节点没有元素，靠模型下标对齐） */
  private boxesOf(containerEl: HTMLElement): Box[] {
    const boxes: Box[] = [];
    for (const child of Array.from(containerEl.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const id = child.dataset.wpId;
      if (!id) continue;
      const rect = child.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      boxes.push({ id, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
    return boxes;
  }

  private containerEl(id: string): HTMLElement | null {
    return id === this.options.rootInfo().id ? this.options.canvas : this.nodeEl(id);
  }

  private canDropInto(nodeId: string): boolean {
    const root = this.options.rootInfo();
    if (nodeId === root.id) return true;
    return this.options.canDropInto ? this.options.canDropInto(nodeId) : true;
  }

  /** 段落这类只有文本的容器：一律追加到末尾（文本不可能被切开插元素） */
  private isTextOnly(node: Node | null): boolean {
    if (!node || node.kind === 'text') return true;
    const kids = node.children ?? [];
    return kids.length > 0 && kids.every((child) => child.kind === 'text');
  }

  private resolveTarget(): DropTarget | null {
    const point = this.pointer;
    const canvas = this.options.canvas;
    const hitEl = document.elementFromPoint(point.x, point.y);
    if (!hitEl || !(hitEl === canvas || canvas.contains(hitEl))) return null;

    const root = this.options.rootInfo();
    const nodeHit = (hitEl as HTMLElement).closest<HTMLElement>('[data-wp-id]');

    // 画布空白（含最后一个元素下方的留白）：追加到页面末尾
    if (!nodeHit) return { parentPath: [root.id], index: this.listOf(root.id).length };

    const draggedId = this.payload?.kind === 'node' ? this.payload.nodeId : undefined;

    // 从命中点往上排好整条祖先链（最深的在前）；页面根自身不算候选容器
    let chain: HTMLElement[] = [];
    for (let el: HTMLElement | null = nodeHit; el && canvas.contains(el) && el !== canvas; ) {
      if (el.dataset.wpId && el.dataset.wpId !== root.id) chain.push(el);
      el = el.parentElement?.closest<HTMLElement>('[data-wp-id]') ?? null;
    }

    // 命中的链里如果出现被拖节点自己，说明指针就在它身上（大块拖动时很常见）：
    // 截到它的祖先，只允许「插到它旁边」；往自己的子树里放一律拒绝。
    if (draggedId) {
      const draggedPath = this.options.pathOf(draggedId);
      const self = chain.findIndex((el) => el.dataset.wpId === draggedId);
      if (self >= 0) chain = chain.slice(self + 1);
      if (chain.some((el) => draggedPath?.includes(el.dataset.wpId!))) return null;
    }

    // 1) 边缘带：由外向内找第一个命中的祖先，当作「插到它前面 / 后面」。
    //    必须由外向内：内容块（`py-16` 的包裹层）通常铺满整块，先看它就会永远停在里面，
    //    永远插不到「整段的后面」。
    for (const el of [...chain].reverse()) {
      const id = el.dataset.wpId!;
      const parentId = this.parentIdOf(id);
      if (!parentId || parentId === draggedId) continue;
      const parentEl = this.containerEl(parentId);
      if (!parentEl) continue;
      const parentNode = this.options.findNode(parentId);
      if (!parentNode || parentNode.kind === 'text') continue;
      if (parentNode.kind === 'element' && parentNode.locked) continue;
      const elBox = boxOf(el);
      if (!elBox) continue;
      const siblings = this.boxesOf(parentEl);
      const axis = detectAxis(siblings.length ? siblings : [elBox]);
      const band = edgeBand(elBox, point, axis);
      if (!band) continue;
      const parentPath = this.options.pathOf(parentId) ?? [parentId];
      const slot = this.slotNameOf(id, parentId);
      const index = this.listOf(parentId, slot).findIndex((child) => child.id === id);
      if (index < 0) continue;
      return { parentPath, index: index + (band === 'end' ? 1 : 0), slot };
    }

    // 2) 在中间：放进最深的可接收容器里（文本段落退化为追加到末尾）
    for (const el of chain) {
      const id = el.dataset.wpId!;
      if (id === draggedId) return null;
      if (!this.canDropInto(id)) continue;
      const node = this.options.findNode(id);
      if (!node || node.kind !== 'element' || LEAF_TAGS.has(node.tag) || node.locked) continue;
      const slotTarget = this.slotOf(id, node);
      if (slotTarget) return slotTarget;
      return this.insideTarget(id, this.boxesOf(el), point);
    }

    // 3) 兜底：落到页面末尾（页面根永远可接收）
    return { parentPath: [root.id], index: this.listOf(root.id).length };
  }

  /** 容器内部：按缝隙取模型下标 */
  private insideTarget(containerId: string, boxes: Box[], point: { x: number; y: number }): DropTarget {
    const path = this.options.pathOf(containerId) ?? [containerId];
    const node = this.options.findNode(containerId);
    const list = this.listOf(containerId);
    if (this.isTextOnly(node)) return { parentPath: path, index: list.length };
    const gap = nearestGap(boxes, point);
    return { parentPath: path, index: this.modelIndexAt(list, boxes, gap) };
  }

  /** 缝隙下标（元素轴）→ 模型下标（text 子节点也算位置） */
  private modelIndexAt(list: Node[], boxes: Box[], gap: number): number {
    const next = boxes[gap];
    if (!next) return list.length;
    const index = list.findIndex((child) => child.id === next.id);
    return index >= 0 ? index : list.length;
  }

  private slotOf(containerId: string, node: Node): DropTarget | null {
    if (node.kind !== 'element' || !node.fragment) return null;
    const fragment = getFragment(node.fragment.id);
    if (!fragment) return null;
    const group =
      this.payload?.kind === 'fragment' && this.payload.fragmentId
        ? getFragment(this.payload.fragmentId)?.group ?? 'inline'
        : 'inline';
    const slot = fragment.slots.find((spec) => {
      const allowed = spec.allowedGroups.length === 0 || spec.allowedGroups.includes(group);
      const used = (node.slots?.[spec.name] ?? []).length;
      return allowed && used < spec.maxItems;
    });
    if (!slot) return null;
    const path = this.options.pathOf(containerId) ?? [containerId];
    return {
      parentPath: [...path, `slot:${slot.name}`],
      index: (node.slots?.[slot.name] ?? []).length,
      slot: slot.name
    };
  }

  private slotNameOf(nodeId: string, parentId: string): string | undefined {
    const path = this.options.pathOf(nodeId);
    if (!path) return undefined;
    const parentIndex = path.lastIndexOf(parentId);
    const segment = parentIndex >= 0 ? path[parentIndex + 1] : undefined;
    return segment?.startsWith('slot:') ? segment.slice(5) : undefined;
  }

  // ---------- 视觉 ----------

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

  private breadcrumb(id: string): string {
    const path = this.options.pathOf(id) ?? [];
    const names: string[] = [];
    for (const segment of path) {
      if (segment.startsWith('slot:')) continue;
      const node = this.options.findNode(segment);
      if (!node) continue;
      names.push(node.kind === 'text' ? '文本' : node.tag);
    }
    if (names.length === 0) return '页面';
    const tail = names.slice(-2).join(' › ');
    return names.length > 2 ? `… › ${tail}` : tail;
  }

  // 落点算一次，视觉跟着落点走：两者必须同源，否则标着这里、松手落到别处
  private computeFrame(): DropFrame & { target: DropTarget | null } {
    const target = this.resolveTarget();
    if (!target) return { target: null, halo: null, line: null, label: '' };

    const containerId = this.nodeIdOfPath(target.parentPath);
    const containerEl = this.containerEl(containerId);
    if (!containerEl) return { target: null, halo: null, line: null, label: '' };
    const rect = containerEl.getBoundingClientRect();
    const halo: Box = { id: containerId, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    const label = this.breadcrumb(containerId);

    // slot 落点没有稳定的 DOM 子轴：框住片段、线压在下沿
    if (target.slot) {
      return {
        target,
        halo,
        line: { axis: 'y', pos: rect.bottom - 6, from: rect.left + 8, to: rect.right - 8 },
        label: `${label} › ${target.slot}`
      };
    }

    const boxes = this.boxesOf(containerEl);
    const axis = detectAxis(boxes);
    const inner = 8;

    if (boxes.length === 0) {
      return {
        target,
        halo,
        line: { axis: 'y', pos: rect.top + Math.min(24, (rect.bottom - rect.top) / 2), from: rect.left + inner, to: rect.right - inner },
        label: `${label}（空）`
      };
    }

    const gap = this.domGapOf(target, boxes);
    if (axis === 'x') {
      const pos = gap < boxes.length ? boxes[gap]!.left : boxes[boxes.length - 1]!.right;
      return { target, halo, line: { axis: 'x', pos, from: rect.top + inner, to: rect.bottom - inner }, label };
    }
    const pos = gap < boxes.length ? boxes[gap]!.top : boxes[boxes.length - 1]!.bottom;
    return { target, halo, line: { axis: 'y', pos, from: rect.left + inner, to: rect.right - inner }, label };
  }

  /** 模型下标 → 元素轴上的缝隙（两侧对齐，插到哪条线就落在哪） */
  private domGapOf(target: DropTarget, boxes: Box[]): number {
    const containerId = this.nodeIdOfPath(target.parentPath);
    const list = this.listOf(containerId, target.slot);
    if (target.index >= list.length) return boxes.length;
    const nextId = list[target.index]?.id;
    const at = nextId ? boxes.findIndex((box) => box.id === nextId) : -1;
    return at >= 0 ? at : boxes.length;
  }

  private nodeIdOfPath(path: string[]): string {
    for (let i = path.length - 1; i >= 0; i -= 1) {
      const segment = path[i]!;
      if (!segment.startsWith('slot:')) return segment;
    }
    return this.options.rootInfo().id;
  }

  private autoScroll(): void {
    const scroller = this.options.scrollEl?.();
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    const edge = 56;
    let speed = 0;
    if (this.pointer.y < rect.top + edge) speed = -Math.ceil((rect.top + edge - this.pointer.y) / 4);
    else if (this.pointer.y > rect.bottom - edge) speed = Math.ceil((this.pointer.y - (rect.bottom - edge)) / 4);
    if (speed === 0) return;
    const before = scroller.scrollTop;
    scroller.scrollTop = before + Math.max(-24, Math.min(24, speed));
    if (scroller.scrollTop !== before && !this.scrollRaf) {
      this.scrollRaf = requestAnimationFrame(() => {
        this.scrollRaf = 0;
        if (this.phase !== 'dragging') return;
        this.schedule();
      });
    }
  }
}

function boxOf(el: HTMLElement): Box | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return { id: el.dataset.wpId ?? '', left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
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

export { containsPoint };