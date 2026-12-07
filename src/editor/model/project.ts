import type { AssetMeta, ElementNode, NavItem, Node, Page, PageNode, Project } from './types';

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
    inlineStyle: init.inlineStyle,
    assetId: init.assetId,
    fragment: init.fragment ?? null,
    props: init.props,
    slots: init.slots,
    children: init.children ?? [],
    rawHtml: init.rawHtml,
    parseStatus: init.parseStatus,
    intent: init.intent
  };
}

export function createTextNode(text: string): Node {
  return { kind: 'text', id: newNodeId(), text };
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
    updatedAt: new Date().toISOString(),
    pages: [page],
    nav,
    assets: {} as Record<string, AssetMeta>
  };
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

/** NodePath：从页面根到目标节点的 id 链 */
export function resolvePath(root: Node, path: string[]): Node | null {
  let current: Node = root;
  for (const id of path) {
    if (current.kind === 'text' || !current.children) return null;
    const next = current.children.find((child) => child.id === id);
    if (!next) return null;
    current = next;
  }
  return current;
}

export function pathOf(root: Node, targetId: string): string[] | null {
  if (root.id === targetId) return [root.id];
  if (root.kind === 'text' || !root.children) return null;
  for (const child of root.children) {
    const sub = pathOf(child, targetId);
    if (sub) return [root.id, ...sub];
  }
  return null;
}
