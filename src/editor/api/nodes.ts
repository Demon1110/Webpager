/**
 * 节点读写 API（对应 GrapesJS `Components` 的树操作 + `getWrapper`）。
 *
 * 节点树仍是唯一数据源；这里只做受限的增删改查，所有写操作走 `commit()`，
 * 因而可撤销、会广播 change / node-inserted / node-removed。
 */
import type { ElementNode, Node, NodeId } from '../model/types';

export interface NodeLocation {
  parentId: string | null;
  index: number;
  slot?: string;
}

export interface NodeHost {
  root(): Node;
  get(id: string): Node | null;
  pathOf(id: string): string[] | null;
  locationOf(id: string): NodeLocation | null;
  insert(node: Node, parentId: string, slot: string | undefined, index: number | undefined): boolean;
  remove(id: string): boolean;
  update(id: string, mutate: (node: ElementNode) => void): boolean;
  move(id: string, parentId: string, slot: string | undefined, index: number | undefined): boolean;
  clone(node: Node): Node;
}

function flatten(node: Node, out: Node[] = []): Node[] {
  out.push(node);
  if (node.kind !== 'element') return out;
  for (const child of node.children ?? []) flatten(child, out);
  for (const list of Object.values(node.slots ?? {})) for (const child of list) flatten(child, out);
  return out;
}

export class NodeManager {
  constructor(private readonly host: NodeHost) {}

  root(): Node {
    return this.host.root();
  }

  /** 当前页所有节点（先序，含 root） */
  getAll(): Node[] {
    return flatten(this.host.root());
  }

  get(id: NodeId): Node | null {
    return this.host.get(id);
  }

  children(id: NodeId, slot?: string): Node[] {
    const node = this.host.get(id);
    if (!node || node.kind !== 'element') return [];
    return slot ? [...(node.slots?.[slot] ?? [])] : [...(node.children ?? [])];
  }

  parent(id: NodeId): Node | null {
    const location = this.host.locationOf(id);
    return location?.parentId ? this.host.get(location.parentId) : null;
  }

  /** 插入子树（会整体换新 id）；`parentId` 缺省为当前页根 */
  insert(node: Node, parentId?: NodeId, slot?: string, index?: number): Node | null {
    const target = parentId ?? this.host.root().id;
    const copy = this.host.clone(node);
    return this.host.insert(copy, target, slot, index) ? copy : null;
  }

  /** 新建元素并插入；返回新节点 */
  add(tag: string, parentId?: NodeId, slot?: string, index?: number): Node | null {
    const element: ElementNode = {
      kind: 'element',
      id: `tmp-${Date.now()}`,
      tag,
      attrs: {},
      classList: [],
      anim: null,
      fragment: null,
      children: []
    };
    return this.insert(element, parentId, slot, index);
  }

  remove(id: NodeId): boolean {
    return this.host.remove(id);
  }

  /** 局部改节点（名称 / 属性 / 类名 / 内联样式等） */
  update(id: NodeId, patch: Partial<ElementNode>): boolean {
    return this.host.update(id, (node) => Object.assign(node, structuredClone(patch)));
  }

  move(id: NodeId, parentId: NodeId, slot?: string, index?: number): boolean {
    return this.host.move(id, parentId, slot, index);
  }

  clone(id: NodeId): Node | null {
    const node = this.host.get(id);
    return node ? this.host.clone(node) : null;
  }

  path(id: NodeId): string[] | null {
    return this.host.pathOf(id);
  }
}
