/**
 * 节点树迭代器（迭代器模式，无 DOM 依赖）。
 *
 * 改之前：`flatten / walk / visit / collect ...` 在 20 个文件里各写一遍递归，
 * 其中一半漏了 `slots`（插槽子树），导致「类名收集 / 图片本地化 / 指纹」在
 * 带插槽的片段实例上扫不到子节点。遍历规则散着写，就等于规则有 20 个版本。
 *
 * 这里把「怎么走」收成一个生成器，调用方只描述「走哪些、什么顺序」：
 *
 * ```ts
 * for (const node of walkElements(root)) { … }              // 先序、含插槽
 * const ids = [...walkNodes(root, { order: 'post' })].map(n => n.id);
 * ```
 *
 * 生成器是惰性的：命中目标就能 `break`，不必先摊平成数组（老的 `collect()` 全都会走完整棵树）。
 */
import type { ElementNode, Node } from './types';

/** 先序 = 父在子前（渲染顺序）；后序 = 子先于父（自底向上统计） */
export type WalkOrder = 'pre' | 'post';

export interface WalkOptions {
  /** 是否产出根节点自身，默认 `true` */
  includeRoot?: boolean;
  /** 是否进入插槽子树（`node.slots`），默认 `true`——漏掉它是老代码的主要 bug 来源 */
  includeSlots?: boolean;
  /** 是否产出文本节点，默认 `true`；只要元素时用 `walkElements` */
  includeText?: boolean;
  /** 顺序，默认 `pre` */
  order?: WalkOrder;
  /** 深度上限（根为 0），`0` 表示只看根 */
  maxDepth?: number;
}

export interface TreeEntry<N extends Node = Node> {
  node: N;
  /** 根为 0 */
  depth: number;
  /** 父节点；根为 `null` */
  parent: ElementNode | null;
  /** 是否来自插槽（`node.slots[slot]`） */
  slot?: string;
}

/** 子节点展平：普通子节点在前，插槽在后（与渲染顺序一致） */
export function childrenOf(node: Node, includeSlots = true): Array<{ node: Node; slot?: string }> {
  if (node.kind !== 'element') return [];
  const out: Array<{ node: Node; slot?: string }> = [];
  for (const child of node.children ?? []) out.push({ node: child });
  if (includeSlots && node.slots) {
    for (const [slot, list] of Object.entries(node.slots)) {
      for (const child of list ?? []) out.push({ node: child, slot });
    }
  }
  return out;
}

/**
 * 深度优先遍历，产出 `{ node, depth, parent, slot }`。
 *
 * 用显式栈而不是递归：深层 HTML（表格套表格）不会爆栈，
 * `maxDepth` 也能在入栈前就剪枝。
 */
export function* walkEntries(root: Node, options: WalkOptions = {}): Generator<TreeEntry> {
  const { includeRoot = true, includeSlots = true, includeText = true, order = 'pre', maxDepth = Infinity } = options;

  type Frame = { node: Node; depth: number; parent: ElementNode | null; slot?: string; exit: boolean };
  const stack: Frame[] = [{ node: root, depth: 0, parent: null, exit: false }];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    const { node, depth, parent, slot } = frame;

    if (order === 'post' && !frame.exit) {
      // 后序：先压一个「回头再产出自己」的标记，再把子节点压上去
      stack.push({ ...frame, exit: true });
      if (depth < maxDepth) {
        const kids = childrenOf(node, includeSlots);
        for (let i = kids.length - 1; i >= 0; i -= 1) {
          stack.push({ node: kids[i].node, depth: depth + 1, parent: node.kind === 'element' ? node : null, slot: kids[i].slot, exit: false });
        }
      }
      continue;
    }

    const isRoot = depth === 0;
    const textOk = node.kind === 'element' || includeText;
    if ((!isRoot || includeRoot) && textOk) yield { node, depth, parent, slot };

    if (order === 'post') continue;

    if (depth < maxDepth) {
      const kids = childrenOf(node, includeSlots);
      for (let i = kids.length - 1; i >= 0; i -= 1) {
        stack.push({ node: kids[i].node, depth: depth + 1, parent: node.kind === 'element' ? node : null, slot: kids[i].slot, exit: false });
      }
    }
  }
}

/** 只要节点本体（最常见用法）；配合 `[...]` 或 `for await` 都行 */
export function* walkNodes(root: Node, options: WalkOptions = {}): Generator<Node> {
  for (const entry of walkEntries(root, options)) yield entry.node;
}

/** 只要元素节点（含根，默认含插槽） */
export function* walkElements(root: Node, options: WalkOptions = {}): Generator<ElementNode> {
  for (const entry of walkEntries(root, { ...options, includeText: false })) {
    if (entry.node.kind === 'element') yield entry.node;
  }
}

/** 一次性收成数组；老代码的 `flatten()` 语义等价 */
export function collectNodes(root: Node, options: WalkOptions = {}): Node[] {
  return [...walkNodes(root, options)];
}

/** 从根到目标的祖先链（不含目标自身），找不到返回空数组 */
export function ancestorsOf(root: Node, id: string): ElementNode[] {
  const trail: ElementNode[] = [];
  const stack: Array<{ node: Node; trail: ElementNode[] }> = [{ node: root, trail: [] }];
  while (stack.length > 0) {
    const { node, trail: path } = stack.pop()!;
    if (node.id === id) {
      trail.push(...path);
      return trail;
    }
    if (node.kind !== 'element') continue;
    const nextTrail = [...path, node];
    for (const child of childrenOf(node)) stack.push({ node: child.node, trail: nextTrail });
  }
  return [];
}

/** 统计子树节点数（含自身，含插槽） */
export function countNodes(root: Node): number {
  let count = 0;
  for (const _ of walkNodes(root)) count += 1;
  return count;
}