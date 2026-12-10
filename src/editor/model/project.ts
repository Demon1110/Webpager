import { DEFAULT_THEME, cloneTheme } from './theme';
import type { AssetMeta, ElementNode, NavItem, Node, Page, PageNode, Project, SanitizeStats } from './types';

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function randomId(prefix: string, length = 8): string {
  let out = '';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) out += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `${prefix}_${out}`;
}

export const newNodeId = (): string => randomId('n');
export const newPageId = (): string => randomId('p');
export const newAssetId = (): string => randomId('a');

/** NavItem id 规则（§5.8）："v_" + 8 位 base36 */
export function newNavItemId(): string {
  let out = '';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  for (const byte of bytes) out += (byte % 36).toString(36);
  return `v_${out}`;
}

export function createPageNode(children: Node[] = []): PageNode {
  return {
    kind: 'element',
    id: newNodeId(),
    tag: 'div',
    attrs: {},
    classList: ['wp-page'],
    fragment: null,
    children
  };
}

export function createElementNode(
  tag: string,
  init: Partial<Omit<ElementNode, 'kind' | 'id' | 'tag'>> = {}
): ElementNode {
  return {
    kind: 'element',
    id: newNodeId(),
    tag,
    attrs: init.attrs ?? {},
    classList: init.classList ?? [],
    anim: init.anim ?? null,
    inlineStyle: init.inlineStyle,
    assetId: init.assetId,
    fragment: init.fragment ?? null,
    sourceFragmentId: init.sourceFragmentId,
    props: init.props,
    slots: init.slots,
    // `null` 是「惰性子树」（内容在 rawHtml 里），不能被 `??` 折叠成空数组
    children: init.children === null ? null : init.children ?? [],
    rawHtml: init.rawHtml,
    parseStatus: init.parseStatus,
    intent: init.intent,
    ...(init.hidden && init.hidden.length > 0 ? { hidden: init.hidden } : {})
  };
}

export function createTextNode(text: string): Node {
  return { kind: 'text', id: newNodeId(), text };
}

/** 深拷贝子树并全部换新 id；片段实例的参数、插槽、动效一并保留 */
export function cloneSubtree(node: Node): Node {
  if (node.kind === 'text') return { kind: 'text', id: newNodeId(), text: node.text };
  const copy: ElementNode = {
    ...node,
    id: newNodeId(),
    attrs: { ...node.attrs },
    classList: [...node.classList],
    inlineStyle: node.inlineStyle ? { ...node.inlineStyle } : node.inlineStyle,
    intent: node.intent ? { ...node.intent } : node.intent,
    anim: node.anim ? { ...node.anim } : node.anim ?? null,
    props: node.props ? { ...node.props } : node.props,
    children: node.children ? node.children.map(cloneSubtree) : node.children
  };
  if (node.slots) {
    copy.slots = Object.fromEntries(Object.entries(node.slots).map(([name, list]) => [name, list.map(cloneSubtree)]));
  }
  return copy;
}

export function createEmptyProject(name = '未命名站点'): Project {
  const page: Page = {
    id: newPageId(),
    title: '首页',
    path: '/',
    meta: {},
    root: createPageNode([])
  };
  const nav: NavItem[] = [
    { id: newNavItemId(), label: '首页', href: '/', children: [] }
  ];
  return {
    schemaVersion: 1,
    id: randomId('proj'),
    name,
    site: { lang: 'zh-CN' },
    updatedAt: new Date().toISOString(),
    pages: [page],
    nav,
    assets: {} as Record<string, AssetMeta>,
    theme: cloneTheme(DEFAULT_THEME),
    sanitize: { scripts: 0, tags: 0, attrs: 0, styles: 0, comments: 0, buttons: 0, lazy: 0 }
  };
}

/** 净化计数累加：只增不减，导出写进 report.json */
export function bumpSanitizeStats(
  base: SanitizeStats | undefined,
  add: Partial<SanitizeStats>
): SanitizeStats {
  const next: SanitizeStats = { scripts: 0, tags: 0, attrs: 0, styles: 0, comments: 0, buttons: 0, lazy: 0 };
  for (const key of Object.keys(next) as (keyof SanitizeStats)[]) {
    next[key] = (base?.[key] ?? 0) + Math.max(0, Math.round(add[key] ?? 0));
  }
  return next;
}

/** 节点树深度优先查找 */
export function findNode(root: Node, id: string): Node | null {
  if (root.id === id) return root;
  if (root.kind === 'text') return null;
  if (!root.children) return null;
  for (const child of root.children) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  if (root.slots) {
    for (const list of Object.values(root.slots)) {
      for (const child of list) {
        const hit = findNode(child, id);
        if (hit) return hit;
      }
    }
  }
  return null;
}

/**
 * NodePath：从页面根到目标节点的 id 链。
 * 片段实例内部的子节点用 `slot:<name>` 段表示一层，如 [root, frag, "slot:items", child]。
 */
export const SLOT_SEGMENT_PREFIX = 'slot:';

export function isSlotSegment(segment: string): boolean {
  return segment.startsWith(SLOT_SEGMENT_PREFIX);
}

export function slotNameOf(segment: string): string {
  return segment.slice(SLOT_SEGMENT_PREFIX.length);
}

export function resolvePath(root: Node, path: string[]): Node | null {
  let current: Node = root;
  let index = 1;
  if (path.length === 0) return root;
  if (path[0] !== root.id) return null;
  while (index < path.length) {
    if (current.kind === 'text') return null;
    const segment = path[index];
    if (isSlotSegment(segment)) {
      const list = current.slots?.[slotNameOf(segment)];
      const childId = path[index + 1];
      if (!list || childId === undefined) return null;
      const next = list.find((child) => child.id === childId);
      if (!next) return null;
      current = next;
      index += 2;
      continue;
    }
    const children = current.children;
    if (!children) return null;
    const next = children.find((child) => child.id === segment);
    if (!next) return null;
    current = next;
    index += 1;
  }
  return current;
}

export function pathOf(root: Node, targetId: string): string[] | null {
  if (root.id === targetId) return [root.id];
  if (root.kind === 'text') return null;
  for (const child of root.children ?? []) {
    const sub = pathOf(child, targetId);
    if (sub) return [root.id, ...sub];
  }
  for (const [name, list] of Object.entries(root.slots ?? {})) {
    for (const child of list) {
      const sub = pathOf(child, targetId);
      if (sub) return [root.id, `${SLOT_SEGMENT_PREFIX}${name}`, ...sub];
    }
  }
  return null;
}

/** 节点在父级里的位置：父节点 id + 插槽名 + 下标（根节点返回 null） */
export interface NodeLocation {
  parentId: string;
  slot?: string;
  index: number;
}

/**
 * 找节点在树里的位置。
 *
 * 与 `pathOf` 互补：`pathOf` 给的是「怎么走到它」，这里给的是「它排在谁的第几个」，
 * 移动、删除、协作 patch 的 `before` 快照都要这个。
 */
export function locateNode(root: Node, targetId: string): NodeLocation | null {
  if (root.kind === 'text') return null;
  const direct = (root.children ?? []).findIndex((child) => child.id === targetId);
  if (direct >= 0) return { parentId: root.id, index: direct };
  for (const [name, list] of Object.entries(root.slots ?? {})) {
    const at = list.findIndex((child) => child.id === targetId);
    if (at >= 0) return { parentId: root.id, slot: name, index: at };
  }
  for (const child of root.children ?? []) {
    const hit = locateNode(child, targetId);
    if (hit) return hit;
  }
  for (const list of Object.values(root.slots ?? {})) {
    for (const child of list) {
      const hit = locateNode(child, targetId);
      if (hit) return hit;
    }
  }
  return null;
}

/** 节点所在的那一层父节点（`children` 或某个 slot 里）；给「同级排序」用 */
export function parentOf(root: Node, targetId: string): ElementNode | null {
  const place = locateNode(root, targetId);
  if (!place) return null;
  const node = findNode(root, place.parentId);
  return node && node.kind === 'element' ? node : null;
}

/** 同一个列表里的兄弟（slot 里的节点只看它所在的 slot） */
export function siblingsOf(root: Node, targetId: string): Node[] | null {
  const place = locateNode(root, targetId);
  const parent = parentOf(root, targetId);
  if (!place || !parent) return null;
  return (place.slot ? parent.slots?.[place.slot] : parent.children) ?? null;
}
