/**
 * 节点级 patch 与统一应用器（§5.12）。
 * 正向套 after、撤销套 before；快照是完整副本，不需要逆 patch。
 */
import type { StyleRule } from '../model/styleSheet';
import type { Node, NodeId } from '../model/types';

export type NodePath = string[];

export type PatchSnapshot = Node | { parentId: NodeId; index: number };

/** 样式集快照：一次样式命令可同时改本页规则与全局规则（缺省=不动） */
export interface StylesSnapshot {
  page?: StyleRule[];
  global?: StyleRule[];
}

export interface Patch {
  op: 'replace' | 'insert' | 'remove' | 'move' | 'styles';
  path: NodePath;
  slot?: string;
  /** move 专用：源列表所在插槽 */
  fromSlot?: string;
  index?: number;
  before?: PatchSnapshot;
  after?: PatchSnapshot;
  /** `styles` 专用：改前 / 改后的规则快照（按数组浅拷贝，撤销直接换回） */
  stylesBefore?: StylesSnapshot;
  stylesAfter?: StylesSnapshot;
}

export interface Command {
  id: string;
  label: string;
  patches: Patch[];
}

export interface CommandResult {
  project: Project;
  inverse: Command;
}

import { pathOf, resolvePath } from '../model/project';
import type { Project } from '../model/types';

function cloneProject(project: Project): Project {
  return structuredClone(project);
}

function isPosition(snapshot: PatchSnapshot): snapshot is { parentId: NodeId; index: number } {
  return 'parentId' in snapshot && 'index' in snapshot;
}

function resolve(project: Project, pageId: string, path: NodePath): Node | null {
  const page = project.pages.find((p) => p.id === pageId);
  if (!page) return null;
  return resolvePath(page.root, path);
}

/** 找到直接包含目标节点的那个数组（children 或某个 slot） */
function findContainingList(node: Node, targetId: string): Node[] | null {
  if (node.kind === 'text') return null;
  if ((node.children ?? []).some((child) => child.id === targetId)) return node.children;
  for (const child of node.children ?? []) {
    const hit = findContainingList(child, targetId);
    if (hit) return hit;
  }
  for (const list of Object.values(node.slots ?? {})) {
    if (list.some((child) => child.id === targetId)) return list;
    for (const child of list) {
      const hit = findContainingList(child, targetId);
      if (hit) return hit;
    }
  }
  return null;
}

/** 插入目标列表：slot 优先，其次容器 children */
function listForInsert(container: Node, slot?: string): Node[] | null {
  if (container.kind === 'text') return null;
  if (slot) {
    container.slots ??= {};
    container.slots[slot] ??= [];
    return container.slots[slot];
  }
  return (container.children ??= []);
}

function findListByParent(root: Node, parentId: string, slot?: string): Node[] | null {
  if (root.kind === 'text') return null;
  if (root.id === parentId) return slot ? root.slots?.[slot] ?? null : root.children;
  for (const child of root.children ?? []) {
    const hit = findListByParent(child, parentId, slot);
    if (hit) return hit;
  }
  for (const list of Object.values(root.slots ?? {})) {
    for (const child of list) {
      const hit = findListByParent(child, parentId, slot);
      if (hit) return hit;
    }
  }
  return null;
}

/** 节点路径 → 容器路径 + slot（path 里 slot 段在倒数第二位） */
function containerOf(path: NodePath): { path: NodePath; slot?: string } {
  const maybeSlot = path.at(-2);
  if (maybeSlot && maybeSlot.startsWith('slot:')) {
    return { path: path.slice(0, -2), slot: maybeSlot.slice(5) };
  }
  return { path: path.slice(0, -1) };
}

/**
 * 约定：`path` 指向**目标节点**；insert / move 的插入位置由 `index` 或位置快照给出，
 * 此时 `path` 指向容器节点（即目标节点本身是容器）；`slot` 给出时插进该片段的插槽。
 */
function applyPatch(project: Project, pageId: string, patch: Patch): void {
  const page = project.pages.find((p) => p.id === pageId);
  if (!page) return;

  if (patch.op === 'styles') {
    const snapshot = patch.stylesAfter;
    if (!snapshot) return;
    if (snapshot.page) page.styles = snapshot.page.length ? structuredClone(snapshot.page) : (delete page.styles, undefined);
    if (snapshot.global) {
      project.globalStyles = snapshot.global.length ? structuredClone(snapshot.global) : (delete project.globalStyles, undefined);
    }
    return;
  }

  if (patch.op === 'insert') {
    const container = resolve(project, pageId, patch.path);
    if (!container) return;
    const list = listForInsert(container, patch.slot);
    if (!list) return;
    if (patch.after && !isPosition(patch.after)) {
      const at = patch.index === undefined ? list.length : Math.min(Math.max(patch.index, 0), list.length);
      list.splice(at, 0, structuredClone(patch.after));
    }
    return;
  }

  if (patch.op === 'move') {
    let from: Node[] | null = null;
    let at = -1;
    const before = patch.before;
    if (before && isPosition(before)) {
      from = findListByParent(page.root, before.parentId, patch.fromSlot);
      at = before.index;
      if (!from || !from[at]) {
        const nodeId = patch.path.at(-1);
        from = nodeId ? findContainingList(page.root, nodeId) : null;
        at = nodeId && from ? from.findIndex((child) => child.id === nodeId) : -1;
      }
    } else {
      const nodeId = patch.path.at(-1);
      from = nodeId ? findContainingList(page.root, nodeId) : null;
      at = nodeId && from ? from.findIndex((child) => child.id === nodeId) : -1;
    }
    if (!from || at < 0) return;

    const container = resolve(project, pageId, patch.path);
    const to = container ? listForInsert(container, patch.slot) : from;
    if (!to) return;
    const [moved] = from.splice(at, 1);
    // `before.index` / `after.index` 记的都是「元素已经就位后的真实下标」。
    // 调用方要自己把「插到第 N 个兄弟前面」换算成这个下标（同一列表往下移要减 1），
    // 否则 [A,B,C] 把 A 放到 B、C 之间会落成 [B,C,A]，而且撤销时下标对不上。
    const target = patch.after && isPosition(patch.after) ? patch.after.index : patch.index ?? to.length;
    to.splice(Math.min(Math.max(target, 0), to.length), 0, moved);
    return;
  }

  const nodeId = patch.path.at(-1);
  if (!nodeId) return;
  const list = findContainingList(page.root, nodeId);
  if (!list) return;
  const index = list.findIndex((child) => child.id === nodeId);
  if (index < 0) return;
  if (patch.op === 'remove') {
    list.splice(index, 1);
    return;
  }
  if (patch.op === 'replace' && patch.after && !isPosition(patch.after)) {
    list[index] = structuredClone(patch.after);
  }
}

function invertPatch(patch: Patch, page: Project['pages'][number]): Patch {
  if (patch.op === 'styles') {
    return { ...patch, stylesBefore: patch.stylesAfter, stylesAfter: patch.stylesBefore };
  }
  switch (patch.op) {
    case 'insert': {
      const nodeId = patch.after && !isPosition(patch.after) ? patch.after.id : '';
      return { ...patch, op: 'remove', path: nodeId ? [...patch.path, nodeId] : patch.path };
    }
    case 'remove': {
      const container = containerOf(patch.path);
      return {
        ...patch,
        op: 'insert',
        path: container.path,
        slot: patch.slot ?? container.slot,
        index: patch.index,
        after: patch.before
      };
    }
    case 'replace':
      return { ...patch, after: patch.before, before: patch.after };
    case 'move': {
      // 反向 move 的目标容器就是原来的源父节点
      const before = patch.before;
      const sourcePath =
        before && isPosition(before) ? pathOf(page.root, before.parentId) ?? patch.path : patch.path;
      return {
        ...patch,
        path: sourcePath,
        before: patch.after,
        after: patch.before,
        slot: patch.fromSlot,
        fromSlot: patch.slot
      };
    }
  }
}

/**
 * `applyCommand` 是唯一写入口：返回新工程与逆命令。
 * 深比较不掉队：undo(do(p)) 的工程 JSON 必须与 p 相等（§10 断言）。
 */
export function applyCommand(project: Project, command: Command, pageId: string): CommandResult {
  const next = cloneProject(project);
  for (const patch of command.patches) applyPatch(next, pageId, patch);
  next.updatedAt = project.updatedAt;
  const inversePage = next.pages.find((p) => p.id === pageId) ?? next.pages[0];
  return {
    project: next,
    inverse: { ...command, id: `${command.id}_undo`, patches: command.patches.map((patch) => invertPatch(patch, inversePage)) }
  };
}

export function undoCommand(project: Project, inverse: Command, pageId: string): Project {
  return applyCommand(project, inverse, pageId).project;
}
