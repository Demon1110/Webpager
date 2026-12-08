/**
 * 组件类型注册表（参考 GrapesJS `Components.addType`）。
 *
 * 这里是"万物皆节点"之上的**一层薄标记**，不是第二套结构：
 * - 节点树仍是唯一数据源，片段插入后照样展开成普通节点；
 * - 类型只是给某些节点挂 `componentType`，用来做识别、默认属性、能力开关、生命周期钩子；
 * - 插件注册类型不需要改渲染管线，`renderNode` 只多问一句"要不要写回标记属性"。
 *
 * 与 GrapesJS 的对照：
 * | GrapesJS | 这里 |
 * | `Components.addType(id, { model, view, isComponent })` | `componentTypes.register(id, { marker / isComponent / defaults / parse / serialize })` |
 * | `isComponent(el)` 解析识别 | `componentTypes.recognize(root)` 遍历节点树打标 |
 * | `component.toHTML()` | `renderNode` 调 `serializeAttrs(node)` 写回标记 |
 * | `draggable / copyable / removable / styleable / layerable` | `capabilities`（缺省全开） |
 * | `init / onRender / onRemove` | `onInsert / onRemove`，由 `commit()` 的 insert/remove 补丁触发 |
 */
import type { ElementNode, Node } from './types';

export interface ComponentCapabilities {
  /** 能否从画布里被拖走 */
  draggable: boolean;
  /** 能否接收别的块 / 节点拖进来（页面根永远例外） */
  droppable: boolean;
  copyable: boolean;
  removable: boolean;
  styleable: boolean;
  layerable: boolean;
}

export const DEFAULT_CAPABILITIES: ComponentCapabilities = {
  draggable: true,
  droppable: false,
  copyable: true,
  removable: true,
  styleable: true,
  layerable: true
};

export interface ComponentHookContext {
  editor: unknown;
  node: ElementNode;
  type: ComponentTypeDefinition;
}

export interface ComponentBlockDefinition {
  /** 在 Blocks 面板里显示的名字；缺省用类型 label */
  label?: string;
  /** 分类 id，或直接给 `{ id, label, open }`（与 GrapesJS Block 的 category 一致） */
  category?: string | { id: string; label?: string; open?: boolean };
  /** 分类内的二级分组（可选） */
  group?: string;
  /** 排序权重，越小越靠前 */
  order?: number;
  /** 面板图标（SVG 片段 / HTML） */
  icon?: string;
}

export interface ComponentTypeDefinition {
  id: string;
  label?: string;
  /** 有 block 的类型才会出现在 Blocks 面板，并且可以被点击 / 拖拽插入 */
  block?: ComponentBlockDefinition;
  /** 插入时展开成节点的 HTML 模板（纯模板，不再有片段参数 / slot） */
  templateHtml?: string;
  /** 识别标记：属性名 + 可选值（值缺省 = 只要有这个属性就算） */
  marker?: { attr: string; value?: string };
  /** 更细的识别条件（标记之外），与 marker 是"或"关系 */
  isComponent?: (node: ElementNode) => boolean;
  /** 识别时补的默认属性（缺省值，不覆盖已有值） */
  defaults?: { attrs?: Record<string, string>; classList?: string[] };
  /** 识别后的规范化钩子（导入 / 粘贴时调用） */
  parse?: (node: ElementNode) => void;
  /** 导出前要写回的属性；缺省用 `defaults.attrs` */
  serialize?: (node: ElementNode) => Record<string, string> | void;
  capabilities?: Partial<ComponentCapabilities>;
  onInsert?: (ctx: ComponentHookContext) => void;
  onRemove?: (ctx: ComponentHookContext) => void;
}

interface RegisteredType extends ComponentTypeDefinition {
  builtin: boolean;
}

export class ComponentTypeRegistry {
  private types = new Map<string, RegisteredType>();

  register(definition: ComponentTypeDefinition, options: { override?: boolean; builtin?: boolean } = {}): boolean {
    const id = definition.id.trim();
    if (!id) throw new Error('组件类型 id 不能为空');
    if (this.types.has(id) && !options.override) {
      console.warn(`[webpager] 组件类型 ${id} 已注册，保留先注册者；需要替换请传 { override: true }`);
      return false;
    }
    this.types.set(id, { ...definition, id, builtin: options.builtin ?? false });
    return true;
  }

  unregister(id: string): boolean {
    return this.types.delete(id);
  }

  /** 运行时改能力开关（参考 `component.set('draggable', false)`）；内置类型也允许改 */
  updateCapabilities(id: string, patch: Partial<ComponentCapabilities>): boolean {
    const type = this.types.get(id);
    if (!type) return false;
    type.capabilities = { ...DEFAULT_CAPABILITIES, ...(type.capabilities ?? {}), ...patch };
    this.types.set(id, type);
    return true;
  }

  has(id: string): boolean {
    return this.types.has(id);
  }

  get(id: string): ComponentTypeDefinition | null {
    return this.types.get(id) ?? null;
  }

  list(): ComponentTypeDefinition[] {
    return [...this.types.values()];
  }

  /** 这个属性名是不是已注册类型的识别标记（`expand` 的 cleanAttrs 据此保留属性） */
  isMarkerAttr(attr: string): boolean {
    for (const type of this.types.values()) {
      if (type.marker?.attr === attr) return true;
    }
    return false;
  }

  /** 节点 → 类型：显式 `componentType` 优先，其次按标记 / 自定义判定 */
  resolve(node: ElementNode): ComponentTypeDefinition | null {
    if (node.componentType) {
      const explicit = this.types.get(node.componentType);
      if (explicit) return explicit;
    }
    // 1. 显式 marker 最优先（插件 / 行为组件不会被通用标签类型抢走）
    for (const type of this.types.values()) {
      if (!type.marker) continue;
      const value = node.attrs[type.marker.attr];
      if (value !== undefined && (type.marker.value === undefined || value === type.marker.value)) return type;
    }
    // 2. 插件注册的自定义 isComponent 优先于内置的通用元素类型
    for (const type of this.types.values()) {
      if (type.builtin || !type.isComponent) continue;
      if (type.isComponent(node)) return type;
    }
    // 3. 最后才是内置通用元素类型（div / p / span / img 等）
    for (const type of this.types.values()) {
      if (!type.builtin || !type.isComponent) continue;
      if (type.isComponent(node)) return type;
    }
    return null;
  }

  /**
   * 遍历节点树打标 + 补默认属性。
   * 返回识别到的节点数；可重复调用（幂等）。
   */
  recognize(root: Node): number {
    let count = 0;
    const visit = (node: Node) => {
      if (node.kind !== 'element') return;
      const type = this.resolve(node);
      if (type) {
        node.componentType = type.id;
        this.applyDefaults(node, type);
        count += 1;
      }
      for (const child of node.children ?? []) visit(child);
      for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
    };
    visit(root);
    return count;
  }

  /** 单节点补类型与默认属性（不遍历子树） */
  apply(node: ElementNode): ComponentTypeDefinition | null {
    const type = this.resolve(node);
    if (!type) return null;
    node.componentType = type.id;
    this.applyDefaults(node, type);
    return type;
  }

  /** 导出前写回的属性（缺省补默认属性，`serialize` 可自定义） */
  serializeAttrs(node: ElementNode): Record<string, string> {
    const type = this.resolve(node);
    if (!type) return {};
    const extra = type.serialize?.(node);
    if (extra) return extra;
    return this.attrsWithDefaults(node, type);
  }

  capabilitiesOf(node: ElementNode): ComponentCapabilities {
    const type = this.resolve(node);
    if (!type) {
      // 未注册节点不能拖拽、不能被拖入，但删除 / 复制等编辑能力保持可用
      return { ...DEFAULT_CAPABILITIES, draggable: false, droppable: false };
    }
    return { ...DEFAULT_CAPABILITIES, ...(type.capabilities ?? {}) };
  }

  can(node: Node | null | undefined, capability: keyof ComponentCapabilities): boolean {
    if (!node || node.kind !== 'element') return false;
    return this.capabilitiesOf(node)[capability];
  }

  /** 类型生命周期钩子；异常隔离，不影响编辑主流程 */
  runHook(node: Node, hook: 'insert' | 'remove', editor: unknown): void {
    if (node.kind !== 'element') return;
    const type = this.resolve(node);
    const fn = hook === 'insert' ? type?.onInsert : type?.onRemove;
    if (!type || !fn) return;
    try {
      fn({ editor, node, type });
    } catch (error) {
      console.error(`[webpager] 组件类型 ${type.id} 的 ${hook} 钩子失败`, error);
    }
  }

  private applyDefaults(node: ElementNode, type: ComponentTypeDefinition): void {
    for (const [key, value] of Object.entries(this.attrsWithDefaults(node, type))) {
      if (node.attrs[key] === undefined) node.attrs[key] = value;
    }
    if (type.defaults?.classList) {
      for (const cls of type.defaults.classList) {
        if (!node.classList.includes(cls)) node.classList.push(cls);
      }
    }
    type.parse?.(node);
  }

  private attrsWithDefaults(node: ElementNode, type: ComponentTypeDefinition): Record<string, string> {
    const defaults = type.defaults?.attrs ?? {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(defaults)) {
      if (node.attrs[key] === undefined) out[key] = value;
    }
    return out;
  }
}

/**
 * 建一份带内置类型的注册表。
 *
 * 编辑器各持一份（`EditorApp.componentTable`），这样同页两个编辑器的插件类型不会互相串味；
 * 不经过编辑器的纯函数调用方用下面那个默认实例。
 */
export function createComponentRegistry(): ComponentTypeRegistry {
  const registry = new ComponentTypeRegistry();
  registerBuiltinComponentTypes(registry);
  return registry;
}

/**
 * 内置类型：目前只有两个"带运行时行为"的片段，识别标记与片段模板里的属性一致。
 * 插件可以用 `editor.registerComponentType(...)` 继续加。
 */
export function registerBuiltinComponentTypes(registry: ComponentTypeRegistry): void {
  registry.register(
    {
      id: 'carousel',
      label: '轮播',
      marker: { attr: 'data-wp-carousel' },
      defaults: { attrs: { 'data-wp-carousel': '' } },
      capabilities: { copyable: true }
    },
    { builtin: true }
  );

  registry.register(
    {
      id: 'drawer',
      label: '移动端抽屉',
      marker: { attr: 'data-wp-drawer' },
      defaults: { attrs: { 'data-wp-drawer': '' } },
      capabilities: { copyable: true }
    },
    { builtin: true }
  );
}

/** 默认实例：只给不经过编辑器的调用方用（片段快照、单测、老的 import 语句） */
export const componentTypes = createComponentRegistry();
