/**
 * 节点工厂（工厂方法 + 注册表，无 DOM 依赖）。
 *
 * 改之前：`kind:'element'` 的结构在 4 个地方各写一遍（`createPageNode` / `createElementNode` /
 * `NodeManager.add` 里手搓 `tmp-${Date.now()}` / 类型定义）。`add()` 那条最糟：
 * 它不生成合法 id、不带 `fragment`、不带 `anim`，只因为「反正 `insert()` 会 clone 换 id」，
 * 形状却依赖下游宽容——工厂一改，它立刻和别的节点不同构。
 *
 * 现在统一入口：
 *
 * ```ts
 * factory.createElement('section', { classList: ['hero'] });
 * factory.create({ kind: 'text', text: '标题' });
 * ```
 *
 * 按 tag 注册的 creator 让宿主能接管特定标签的产出（例如 `<form>` 自动带 `data-wp-form`），
 * 或给 `webpager-lib` 的调用方一个「建节点时统一插审计属性」的位置。
 */
import { createElementNode, createPageNode, createTextNode, newNodeId } from './project';
import type { ElementNode, Node, PageNode } from './types';

export interface TextSpec {
  kind: 'text';
  text: string;
}

/**
 * 元素规格 = 元素节点的全部可选字段 + 两个便捷项。
 * 刻意兼容 `Partial<ElementNode>`：`name / locked / visible / fragment` 这些字段
 * 在工厂里不能被悄悄丢掉（老代码 `add()` 只传 tag，就是因为手搓时没法表达它们）。
 */
export interface ElementSpec extends Partial<Omit<ElementNode, 'kind' | 'id' | 'tag' | 'children'>> {
  kind?: 'element';
  tag: string;
  /**
   * 子节点。`null` = **惰性子树**：内容留在 `rawHtml` 里原样输出，不再往下拆节点。
   * 图标这类「一个 svg 就是一颗」的整体控件用它——插十个图标不该多出几百个节点。
   */
  children?: Node[] | null;
  /** 便捷写法：等价于 `children: [createTextNode(text)]` */
  text?: string;
}

export interface PageSpec {
  kind: 'page';
  children?: Node[];
}

export type NodeSpec = TextSpec | ElementSpec | PageSpec;

/** 自定义 creator：拿到规格，返回新节点（应自己保证 id 唯一） */
export type NodeCreator = (spec: ElementSpec, factory: NodeFactory) => ElementNode;

/** 标签 → creator；`'*'` 是兜底 */
export class NodeFactory {
  private readonly creators = new Map<string, NodeCreator>();

  /**
   * 注册标签专属 creator；返回注销函数。
   * `tag` 传 `'*'` 表示接管所有未命中的标签（默认已经是 `createElementNode`，一般只在测试里覆盖）。
   */
  register(tag: string, creator: NodeCreator): () => void {
    const key = tag.trim().toLowerCase();
    if (!key) throw new Error('节点 creator 必须指定 tag（或 "*"）');
    this.creators.set(key, creator);
    return () => {
      if (this.creators.get(key) === creator) this.creators.delete(key);
    };
  }

  /**
   * 绕过 creator 直接造一个基础节点。
   * 自定义 creator 里需要「先造个普通节点再加工」时用它，否则会自己调自己（栈溢出）。
   */
  createBase(tag: string, init: Partial<Omit<ElementSpec, 'kind' | 'tag'>> = {}): ElementNode {
    return defaultCreator({ ...init, tag }, this);
  }

  has(tag: string): boolean {
    return this.creators.has(tag.trim().toLowerCase());
  }

  createElement(tag: string, init: Partial<Omit<ElementSpec, 'kind' | 'tag'>> = {}): ElementNode {
    const key = tag.trim().toLowerCase();
    const creator = this.creators.get(key) ?? this.creators.get('*') ?? defaultCreator;
    return creator({ ...init, tag }, this);
  }

  createText(text: string): Node {
    return createTextNode(text);
  }

  createPage(children: Node[] = []): PageNode {
    return createPageNode(children);
  }

  /** 统一入口：按 `kind` 分派；未知 kind 直接抛错（宁可早失败，也不要造出半个节点） */
  create(spec: NodeSpec): Node {
    if (spec.kind === 'text') return this.createText(spec.text);
    if (spec.kind === 'page') return this.createPage(spec.children ?? []);
    return this.createElement(spec.tag, {
      attrs: spec.attrs,
      classList: spec.classList,
      inlineStyle: spec.inlineStyle,
      slots: spec.slots,
      text: spec.text,
      children: spec.children,
      name: spec.name,
      locked: spec.locked,
      visible: spec.visible
    });
  }

  /** 生成合法 id（宿主自定义 creator 需要它时用，避免再造 `tmp-xxx`） */
  newId(): string {
    return newNodeId();
  }
}

const defaultCreator: NodeCreator = (spec) => {
  const node = createElementNode(spec.tag, {
    attrs: spec.attrs,
    classList: spec.classList,
    inlineStyle: spec.inlineStyle,
    slots: spec.slots,
    anim: spec.anim,
    assetId: spec.assetId,
    fragment: spec.fragment,
    sourceFragmentId: spec.sourceFragmentId,
    props: spec.props,
    rawHtml: spec.rawHtml,
    parseStatus: spec.parseStatus,
    intent: spec.intent,
    hidden: spec.hidden,
    children: spec.text !== undefined ? [createTextNode(spec.text)] : spec.children === null ? null : spec.children ?? []
  });
  // `createElementNode` 只认它自己列出的字段，图层名 / 锁定 / 可见在这里补齐
  if (spec.name !== undefined) node.name = spec.name;
  if (spec.locked !== undefined) node.locked = spec.locked;
  if (spec.visible !== undefined) node.visible = spec.visible;
  return node;
};

/**
 * 默认实例：`api/Nodes` 与内部建节点默认用它。
 * 需要隔离的宿主（同页多个互不干扰的编辑器 / 测试）自行 `new NodeFactory()` 注入。
 */
export const nodeFactory = new NodeFactory();