/**
 * 节点读写 API（对应 GrapesJS `Components` 的树操作 + `getWrapper`）。
 *
 * 节点树仍是唯一数据源；这里只做受限的增删改查，所有写操作走 `commit()`，
 * 因而可撤销、会广播 change / node-inserted / node-removed。
 *
 * 两个模式落点：
 * - **工厂**：建节点统一走 `NodeFactory`，不再手搓 `tmp-${Date.now()}` 这种非法 id；
 *   宿主可注入自己的工厂，按标签接管产出。
 * - **迭代器**：树遍历统一走 `walkEntries`，含插槽子树（老的本地 `flatten` 漏了 slots）。
 */
import { nodeFactory, type ElementSpec, type NodeFactory, type NodeSpec } from '../model/nodeFactory';
import { collectNodes, walkEntries, type WalkOptions } from '../model/treeIterator';
import type { ElementNode, Node, NodeId } from '../model/types';
import type { NodesApi } from './contracts';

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
  /** 建节点用的工厂；缺省用模块级默认实例 */
  factory?: NodeFactory;
}

export class NodeManager implements NodesApi {
  constructor(private readonly host: NodeHost) {}

  private get factory(): NodeFactory {
    return this.host.factory ?? nodeFactory;
  }

  root(): Node {
    return this.host.root();
  }

  /** 当前页所有节点（先序，含根、含插槽） */
  getAll(): Node[] {
    return collectNodes(this.host.root());
  }

  /** 只要元素节点；`getAll()` 的常用子集，省掉调用方自己 filter */
  getElements(): ElementNode[] {
    return this.getAll().filter((node): node is ElementNode => node.kind === 'element');
  }

  /**
   * 按需遍历，不摊平数组：大工程里「找第一个满足条件的节点」不必先建全量数组。
   * 用法：`for (const { node, depth } of editor.Nodes.walk({ order: 'post' })) …`
   */
  walk(options: WalkOptions = {}) {
    return walkEntries(this.host.root(), options);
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

  /**
   * 新建元素并插入；返回新节点。
   * `init` 可给属性 / 类名 / 子节点，等价于先 `create` 再 `insert`，但只走一次 id 分配。
   */
  add(
    tag: string,
    parentId?: NodeId,
    slot?: string,
    index?: number,
    init: Partial<Omit<ElementSpec, 'kind' | 'tag'>> = {}
  ): Node | null {
    const element = this.factory.createElement(tag, init);
    return this.insert(element, parentId, slot, index);
  }

  /** 通用建节点入口（不插入），形状与工厂一致：`create({ kind: 'text', text: 'Hi' })` */
  create(spec: NodeSpec): Node {
    return this.factory.create(spec);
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