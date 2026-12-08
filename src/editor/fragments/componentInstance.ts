/** 组件块实例化：把已注册类型的 `templateHtml` 展开成普通节点树 */
import { componentTypes, type ComponentTypeRegistry } from '../model/components';
import { walkElements } from '../model/treeIterator';
import type { ElementNode } from '../model/types';
import { htmlToNodes } from './expand';

export function createComponentInstance(typeId: string, registry: ComponentTypeRegistry = componentTypes): ElementNode | null {
  const type = registry.get(typeId);
  if (!type?.templateHtml) return null;
  const nodes = htmlToNodes(type.templateHtml, registry);
  const elements = nodes.filter((node): node is ElementNode => node.kind === 'element');
  const root = elements[0];
  if (!root) return null;

  root.componentType = typeId;
  registry.apply(root);
  // 用统一迭代器而不是本地递归：插槽子树里的嵌套组件（比如 tab 里放 carousel）
  // 之前会漏掉 `registry.apply`，拿不到 draggable / removable 能力
  for (const node of walkElements(root, { includeRoot: false })) {
    if (!node.componentType) registry.apply(node);
  }
  return root;
}
