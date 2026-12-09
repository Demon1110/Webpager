/**
 * 图片替换的目标解析（纯树逻辑，不依赖编辑器）。
 *
 * 选中的可能是 `<img>` 本身，也可能是包着它的 `<figure>` / 卡片容器：
 * 只有「子树里恰好一张图」才敢替它换图，多于一张说不清换哪张，就不提供入口。
 */
import type { Node } from './types';

export function resolveImageTarget(node: Node | null): string | null {
  if (!node || node.kind !== 'element') return null;
  if (node.tag === 'img') return node.id;
  const found: string[] = [];
  const visit = (current: Node): void => {
    if (found.length > 1 || current.kind !== 'element') return;
    if (current.tag === 'img') {
      found.push(current.id);
      return;
    }
    for (const child of current.children ?? []) visit(child);
  };
  for (const child of node.children ?? []) visit(child);
  return found.length === 1 ? found[0] : null;
}

/** 素材被哪些节点引用（跨全部页面，含插槽） */
export function collectAssetUsage(
  pages: Array<{ root: Node }>,
  assetId: string
): { count: number; nodeIds: string[] } {
  const nodeIds: string[] = [];
  const visit = (node: Node): void => {
    if (node.kind !== 'element') return;
    if (node.assetId === assetId) nodeIds.push(node.id);
    for (const child of node.children ?? []) visit(child);
    for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
  };
  for (const page of pages) visit(page.root);
  return { count: nodeIds.length, nodeIds: nodeIds.slice(0, 20) };
}