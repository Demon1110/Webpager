/** 组件块实例化：把已注册类型的 `templateHtml` 展开成普通节点树 */
import { componentTypes, type ComponentTypeRegistry } from '../model/components';
import type { ElementNode, Node } from '../model/types';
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
  const applyChildren = (node: Node) => {
    if (node.kind !== 'element') return;
    for (const child of node.children ?? []) {
      if (child.kind !== 'element') continue;
      if (!child.componentType) registry.apply(child);
      applyChildren(child);
    }
  };
  applyChildren(root);
  return root;
}
