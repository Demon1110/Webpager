/**
 * `Patch` / `Command` → CRDT 操作。
 *
 * 这是「单机 patch 栈」和「可合并内核」之间的翻译层：patch 里的 `path` / `index` 是**本机位置**，
 * 换成本机此刻能算出的顺序键 + 稳定 id。翻译完这条命令就与「谁先到」无关了。
 *
 * 三条实现细节值得记住：
 * - `insert` 用 `ordAt` 在相邻两个兄弟之间取键，所以并发插到同一位置也不会错位（同 ord 由 id 决胜）；
 * - `replace` 走「结构对齐」而不是「整块重写」，否则会被判成一次大范围 LWW；
 * - `remove` 只写墓碑，子树靠「墓碑父节点不可达」自然消失（不做级联墓碑，省 op 数量）。
 */
import type { Command, Patch } from '../commands/patch';
import { resolvePath } from '../model/project';
import type { Node, Project } from '../model/types';
import type { CollabDoc, CrdtOp } from './doc';
import { ordAt, ordBetween } from './order';
import { ProjectProjector, fieldsOfNode } from './projectSync';

const slotKeyOf = (slot?: string): string => (slot ? `slot:${slot}` : 'children');

function resolveContainer(project: Project, pageId: string, path: string[]): Node | null {
  const page = project.pages.find((entry) => entry.id === pageId);
  if (!page) return null;
  return resolvePath(page.root, path);
}

/** 取某个容器列表里第 index 个节点（move 的 before 快照只有位置，没有 id） */
function childAt(
  project: Project,
  pageId: string,
  parentId: string,
  slot: string | undefined,
  index: number
): Node | null {
  const page = project.pages.find((entry) => entry.id === pageId);
  if (!page) return null;
  const container = findNodeById(page.root, parentId);
  if (!container || container.kind === 'text') return null;
  const list = slot ? container.slots?.[slot] : container.children;
  return list?.[index] ?? null;
}

function findNodeById(node: Node, id: string): Node | null {
  if (node.id === id) return node;
  if (node.kind === 'text') return null;
  for (const child of node.children ?? []) {
    const hit = findNodeById(child, id);
    if (hit) return hit;
  }
  for (const list of Object.values(node.slots ?? {})) {
    for (const child of list) {
      const hit = findNodeById(child, id);
      if (hit) return hit;
    }
  }
  return null;
}

/** 目标列表里「第 index 位」该用的顺序键，以及插入点两侧的兄弟键（冲突检测的锚点对） */
function slotAt(
  doc: CollabDoc,
  parent: string,
  slot: string,
  index: number,
  excludeId?: string
): { ord: string; lo: string | null; hi: string | null } {
  const ords = doc
    .childrenOf(parent, slot)
    .filter((view) => view.id !== excludeId)
    .map((view) => view.place!.ord);
  const at = Math.max(0, Math.min(index, ords.length));
  return { ord: ordAt(ords, index), lo: at > 0 ? ords[at - 1] : null, hi: at < ords.length ? ords[at] : null };
}

/**
 * 生成 op 时的旁听钩子：`bridge` 用它记下「我插在哪两个兄弟之间」，
 * 后续远端插入落在同一锚点对时即可提示「同锚点并发插入」。
 */
export interface OpsHooks {
  onInsert?(info: {
    nodeId: string;
    parent: string;
    slot: string;
    ord: string;
    lo: string | null;
    hi: string | null;
  }): void;
}

/** 新子树整块写入（insert 用；子节点顺序是新分配的，不需要对齐旧状态） */
function writeSubtree(doc: CollabDoc, node: Node, parent: string, slot: string, ord: string): CrdtOp[] {
  const ops: CrdtOp[] = [doc.putNode(node.id, { place: { parent, slot, ord }, fields: fieldsOfNode(node) })];
  if (node.kind === 'text') return ops;
  let previous: string | null = null;
  for (const child of node.children ?? []) {
    previous = ordBetween(previous, null);
    ops.push(...writeSubtree(doc, child, node.id, 'children', previous));
  }
  for (const [name, list] of Object.entries(node.slots ?? {})) {
    previous = null;
    for (const child of list) {
      previous = ordBetween(previous, null);
      ops.push(...writeSubtree(doc, child, node.id, `slot:${name}`, previous));
    }
  }
  return ops;
}

/** 让内核里某个列表与给定的节点数组对齐：多的删、少的补、顺序按数组来 */
function reconcileList(doc: CollabDoc, parent: string, slot: string, list: Node[] | null): CrdtOp[] {
  const ops: CrdtOp[] = [];
  const existing = doc.childrenOf(parent, slot);
  const wanted = new Set((list ?? []).map((node) => node.id));
  for (const view of existing) {
    if (!wanted.has(view.id)) ops.push(doc.deleteNode(view.id));
  }

  let previous: string | null = null;
  for (const child of list ?? []) {
    const known = existing.find((view) => view.id === child.id)?.place;
    let ord: string = known ? known.ord : ordBetween(previous, null);
    if (previous !== null && ord <= previous) ord = ordBetween(previous, null);
    ops.push(...reconcileSubtree(doc, child, parent, slot, ord));
    previous = ord;
  }
  return ops;
}

/**
 * 已存在的节点被替换时用：字段按字段更新 + 子结构对齐。
 *
 * `content` 只在「这条 patch 的目标就是这个节点」时为 true：结构对齐时走到的文本子节点
 * 不该被祖先 patch 里那份**旧快照**覆盖回去（否则改父节点类名会把别人刚改的正文改回去）。
 */
function reconcileSubtree(
  doc: CollabDoc,
  node: Node,
  parent: string,
  slot: string,
  ord: string,
  content = false
): CrdtOp[] {
  if (node.kind === 'text') {
    // 文本节点不能整段 LWW：两人同段落各改一处，整段覆盖等于把对方的字删掉。
    // 这里只更新位置与非文本字段，正文改走字符级 delta（`doc.setText` 内部做前缀/后缀 diff）。
    const ops: CrdtOp[] = [];
    // 先记下「进来时有没有」：下面 putNode 会把新节点登记进去，之后 `has` 就分不出新旧了
    const existed = doc.has(node.id);
    const current = doc.placeOf(node.id);
    const moved = !current || current.parent !== parent || current.slot !== slot || current.ord !== ord;
    const { text: _text, ...rest } = fieldsOfNode(node) as Record<string, unknown>;
    if (moved || Object.keys(rest).length > 0) {
      ops.push(doc.putNode(node.id, { ...(moved ? { place: { parent, slot, ord } } : {}), fields: rest }));
    }
    if (content || !existed) {
      // 目标节点自己没有内核记录时，正文必须写进去；否则新建的文本节点会是空的
      const textOp = doc.setText(node.id, String(node.text ?? ''));
      if (textOp) ops.push(textOp);
    }
    return ops;
  }
  const ops: CrdtOp[] = [doc.putNode(node.id, { place: { parent, slot, ord }, fields: fieldsOfNode(node) })];
  ops.push(...reconcileList(doc, node.id, 'children', node.children));
  for (const [name, list] of Object.entries(node.slots ?? {})) {
    ops.push(...reconcileList(doc, node.id, `slot:${name}`, list));
  }
  return ops;
}

/** 单条 patch → 操作。无法定位（例如容器已被删）时返回空数组，调用方按「这条 patch 不参与合并」处理 */
export function opsFromPatch(
  doc: CollabDoc,
  project: Project,
  pageId: string,
  patch: Patch,
  hooks?: OpsHooks
): CrdtOp[] {
  if (patch.op === 'styles') {
    const after = patch.stylesAfter;
    if (!after) return [];
    const ops: CrdtOp[] = [];
    if (after.page) ops.push(doc.putNode(pageId, { fields: { 'page.styles': after.page } }));
    if (after.global) ops.push(doc.putMeta('project.globalStyles', after.global));
    return ops;
  }

  if (patch.op === 'insert') {
    const container = resolveContainer(project, pageId, patch.path);
    const after = patch.after;
    if (!container || !after || 'parentId' in after) return [];
    const slot = slotKeyOf(patch.slot);
    const ops: CrdtOp[] = [];
    if (patch.slot) {
      // 容器第一次被写进这个插槽：把插槽名补进字段，否则还原时不知道该读哪个列表
      const names = new Set<string>(
        Array.isArray((doc.fieldsOf(container.id) as Record<string, unknown>).slots)
          ? ((doc.fieldsOf(container.id) as Record<string, unknown>).slots as string[])
          : []
      );
      if (!names.has(patch.slot)) {
        names.add(patch.slot);
        ops.push(doc.putNode(container.id, { fields: { slots: [...names] } }));
      }
    }
    const index = patch.index === undefined ? doc.childrenOf(container.id, slot).length : patch.index;
    const at = slotAt(doc, container.id, slot, index);
    ops.push(...writeSubtree(doc, after, container.id, slot, at.ord));
    hooks?.onInsert?.({ nodeId: after.id, parent: container.id, slot, ord: at.ord, lo: at.lo, hi: at.hi });
    return ops;
  }

  if (patch.op === 'move') {
    const container = resolveContainer(project, pageId, patch.path);
    if (!container) return [];
    // 被移动的节点是谁？`path` 指的是**目标容器**，所以要从 before 的位置快照里读。
    // 拿不到就退回 `path` 末段（patch.ts 也这么做，保持两边口径一致）。
    const before = patch.before;
    let nodeId: string | undefined;
    if (before && 'parentId' in before) {
      nodeId = childAt(project, pageId, before.parentId, patch.fromSlot, before.index)?.id;
    }
    nodeId ??= patch.path.at(-1);
    if (!nodeId) return [];
    const slot = slotKeyOf(patch.slot);
    const target = patch.after && 'index' in patch.after ? patch.after.index : (patch.index ?? 0);
    return [doc.putNode(nodeId, { place: { parent: container.id, slot, ord: slotAt(doc, container.id, slot, target, nodeId).ord } })];
  }

  const nodeId = patch.path.at(-1);
  if (!nodeId) return [];

  if (patch.op === 'remove') return [doc.deleteNode(nodeId)];

  const after = patch.after;
  if (!after || 'parentId' in after) return [];
  const place = doc.placeOf(nodeId);
  if (place) return reconcileSubtree(doc, after, place.parent, place.slot, place.ord, true);
  // 内核里没有这个节点（例如一端从旧快照接入）：退回「插到页根末尾」
  const page = project.pages.find((entry) => entry.id === pageId);
  const parent = page?.root.id;
  if (!parent) return [];
  return reconcileSubtree(doc, after, parent, 'children', slotAt(doc, parent, 'children', Number.MAX_SAFE_INTEGER).ord);
}

/**
 * 一整条命令 → 操作列表（按 patch 顺序，保证同一命令内部的因果顺序）
 *
 * 同一命令的多条 patch 是**先后**语义：后一条的路径依赖前一条的结果，所以每条之后都要
 * 用内核视图重建一份 project 当下一条的定位依据。这条重建**只读**，于是可以放心用增量投影——
 * 一条 20 个 patch 的拖动不再做 20 次整档重建，只重走 20 次脏路径。
 */
export function opsFromCommand(
  doc: CollabDoc,
  project: Project,
  pageId: string,
  command: Command,
  hooks?: OpsHooks
): CrdtOp[] {
  const ops: CrdtOp[] = [];
  if (command.patches.length < 2) {
    // 单 patch 用不上游标重建，省掉一次投影
    for (const patch of command.patches) ops.push(...opsFromPatch(doc, project, pageId, patch, hooks));
    return ops;
  }

  // 投影器订阅了 doc：用完必须 dispose，否则 doc 会一直攥着它（每个命令泄漏一个监听器）
  const projector = new ProjectProjector(doc);
  try {
    let cursor = project;
    for (const patch of command.patches) {
      ops.push(...opsFromPatch(doc, cursor, pageId, patch, hooks));
      cursor = projector.project();
    }
  } finally {
    projector.dispose();
  }
  return ops;
}