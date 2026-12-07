/**
 * 节点级 patch 与统一应用器（§5.12）。
 * 正向套 after、撤销套 before；快照是完整副本，不需要逆 patch。
 */
import type { Node, NodeId } from '../model/types';

export type NodePath = string[];

export type PatchSnapshot = Node | { parentId: NodeId; index: number };

export interface Patch {
  op: 'replace' | 'insert' | 'remove' | 'move';
  path: NodePath;
  slot?: string;
  index?: number;
  before?: PatchSnapshot;
  after?: PatchSnapshot;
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

import type { Project } from '../model/types';

function cloneProject(project: Project): Project {
  return structuredClone(project);
}

function isPosition(snapshot: PatchSnapshot): snapshot is { parentId: NodeId; index: number } {
  return 'parentId' in snapshot && 'index' in snapshot;
}

function childrenOf(node: Node): Node[] | null {
  return node.kind === 'text' ? null : node.children;
}

function resolve(project: Project, pageId: string, path: NodePath): Node | null {
  const page = project.pages.find((p) => p.id === pageId);
  if (!page) return null;
  if (path.length === 0) return page.root;
  if (path[0] !== page.root.id) return null;
  let current: Node = page.root;
  for (const id of path.slice(1)) {
    const children = childrenOf(current);
    if (!children) return null;
    const next = children.find((child) => child.id === id);
    if (!next) return null;
    current = next;
  }
  return current;
}

/**
 * 约定：`path` 指向**目标节点**；insert / move 的插入位置由 `index` 或位置快照给出，
 * 此时 `path` 指向容器节点（即目标节点本身是容器）。
 */
function applyPatch(project: Project, pageId: string, patch: Patch): void {
  const isContainerPatch = patch.op === 'insert' || patch.op === 'move';
  const container = resolve(project, pageId, isContainerPatch ? patch.path : patch.path.slice(0, -1));
  if (!container) return;
  const children = childrenOf(container);
  if (!children) return;
  const index = patch.index ?? children.findIndex((child) => child.id === patch.path.at(-1));

  switch (patch.op) {
    case 'insert': {
      if (patch.after && !isPosition(patch.after)) {
        const at = patch.index === undefined ? children.length : Math.min(patch.index, children.length);
        children.splice(at, 0, structuredClone(patch.after));
      }
      return;
    }
    case 'remove': {
      if (index >= 0) children.splice(index, 1);
      return;
    }
    case 'replace': {
      if (index >= 0 && patch.after && !isPosition(patch.after)) {
        children[index] = structuredClone(patch.after);
      }
      return;
    }
    case 'move': {
      const before = patch.before;
      const after = patch.after;
      if (!before || !after || !isPosition(before) || !isPosition(after)) return;
      const [moved] = children.splice(before.index, 1);
      if (!moved) return;
      children.splice(after.index, 0, moved);
      return;
    }
  }
}

function invertPatch(patch: Patch): Patch {
  switch (patch.op) {
    case 'insert':
      return { ...patch, op: 'remove' };
    case 'remove':
      return { ...patch, op: 'insert', after: patch.before };
    case 'replace':
      return { ...patch, after: patch.before, before: patch.after };
    case 'move':
      return { ...patch, before: patch.after, after: patch.before };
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
  return { project: next, inverse: { ...command, id: `${command.id}_undo`, patches: command.patches.map(invertPatch) } };
}

export function undoCommand(project: Project, inverse: Command, pageId: string): Project {
  return applyCommand(project, inverse, pageId).project;
}
