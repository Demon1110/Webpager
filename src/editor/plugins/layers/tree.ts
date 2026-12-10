/**
 * 图层树的模板：**纯函数**，输入一棵树 + 折叠/选中状态，输出 HTML。
 *
 * 从 `ui/pagesLayerPanel.ts` 原样搬过来，只把「View 的私有方法」换成「参数化的函数」：
 * 插件只负责 `editor.addSlot`，模板不碰编辑器，单测可以直接喂一棵树断言 HTML。
 *
 * - `children` 与 `slots` 都展开，文本节点跳过（图层树的最小单位是元素）；
 * - 行尾的上移 / 下移 / 拖拽把手只画在选中行上，工具多一行就够，不用整行悬浮；
 * - 折叠状态只影响展示，不写工程，由调用方自己存。
 */
import type { ElementNode, Node } from '../../model/types';
import { escapeAttr, escapeHtml } from '../../util/escape';

export interface LayerTreeHost {
  t(path: string, params?: Record<string, string | number>): string;
  /** 当前选中节点，用来给行加 `is-selected` 与工具条 */
  selectedId(): string | null;
  isCollapsed(id: string): boolean;
  /** 页面标题，根行（Body）的悬停提示 */
  rootTitle?: string;
}

/** 含根、含插槽的节点总数（标题里的计数口径） */
export function countLayerNodes(node: Node): number {
  if (node.kind === 'text') return 0;
  let count = 1;
  for (const child of node.children ?? []) count += countLayerNodes(child);
  for (const list of Object.values(node.slots ?? {})) for (const child of list) count += countLayerNodes(child);
  return count;
}

/** 整棵树：根行（Body）+ 子级 */
export function layerTreeHtml(root: ElementNode, host: LayerTreeHost): string {
  const collapsed = host.isCollapsed(root.id);
  return `<div class="wp-layer-tree" data-layer-tree role="tree">
      <div class="wp-layer-row wp-layer-root" data-layer-row="${escapeAttr(root.id)}" style="--depth:0">
        <button class="wp-layer-arrow" type="button" data-layer-toggle="${escapeAttr(root.id)}" aria-expanded="${
          collapsed ? 'false' : 'true'
        }" aria-label="${escapeAttr(host.t('展开 / 折叠'))}">${collapsed ? '▸' : '▾'}</button>
        <button class="wp-layer-main" type="button" data-layer-root title="${escapeAttr(host.rootTitle ?? '')}">
          <span class="wp-layer-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg></span>
          <span class="wp-layer-name">Body</span>
        </button>
      </div>
      <div class="wp-layer-children">${collapsed ? '' : childrenHtml(root, 1, host) || emptyHtml(host)}</div>
    </div>`;
}

function childrenHtml(node: ElementNode, depth: number, host: LayerTreeHost): string {
  const rows: string[] = [];
  for (const child of node.children ?? []) {
    if (child.kind === 'element') rows.push(nodeHtml(child, depth, host));
  }
  // 插槽内容不是 children，单独标出来，仍然可以被点选
  for (const [slot, list] of Object.entries(node.slots ?? {})) {
    for (const child of list) {
      if (child.kind !== 'element') continue;
      rows.push(nodeHtml(child, depth, host, slot));
    }
  }
  return rows.join('');
}

/** 空画布提示只在根层出现，嵌在深层容器里的空列表什么都不画 */
function emptyHtml(host: LayerTreeHost): string {
  return `<div class="wp-layer-empty">${escapeHtml(host.t('画布里还没有内容'))}</div>`;
}

/** 选中行尾的排序工具：上移 / 下移 / 拖拽把手 */
function toolsHtml(nodeId: string, host: LayerTreeHost): string {
  const id = escapeAttr(nodeId);
  const label = (key: string) => escapeAttr(host.t(key));
  const btn = (dir: 'up' | 'down', path: string) =>
    `<button class="wp-layer-tool" type="button" data-layer-nudge="${id}" data-nudge-dir="${dir}" title="${label(
      dir === 'up' ? '上移一层' : '下移一层'
    )}" aria-label="${label(dir === 'up' ? '上移一层' : '下移一层')}"><svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg></button>`;
  return `<span class="wp-layer-tools">
        ${btn('up', '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>')}
        ${btn('down', '<path d="M12 5v14"/><path d="m5 12 7 7 7-7"/>')}
        <button class="wp-layer-tool wp-layer-grip" type="button" data-layer-grip="${id}" title="${label(
          '拖动到任意节点'
        )}" aria-label="${label('拖动到任意节点')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01"/></svg></button>
      </span>`;
}

function nodeHtml(node: ElementNode, depth: number, host: LayerTreeHost, slot?: string): string {
  const hasChildren =
    (node.children ?? []).some((child) => child.kind === 'element') ||
    Boolean(node.slots && Object.values(node.slots).some((list) => list.some((child) => child.kind === 'element')));
  const collapsed = host.isCollapsed(node.id);
  const name = node.name?.trim();
  const selected = host.selectedId() === node.id;
  return `<div class="wp-layer-node" data-layer-node="${escapeAttr(node.id)}">
      <div class="wp-layer-row${selected ? ' is-selected' : ''}" data-layer-row="${escapeAttr(node.id)}" style="--depth:${depth}" role="treeitem" aria-level="${depth + 1}" aria-expanded="${
        hasChildren ? (!collapsed).toString() : ''
      }">
        ${
          hasChildren
            ? `<button class="wp-layer-arrow" type="button" data-layer-toggle="${escapeAttr(node.id)}" aria-label="${escapeAttr(
                host.t('展开 / 折叠')
              )}">${collapsed ? '▸' : '▾'}</button>`
            : '<span class="wp-layer-arrow" aria-hidden="true"></span>'
        }
        <button class="wp-layer-main" type="button" data-layer-select="${escapeAttr(node.id)}" title="${escapeAttr(
          `<${node.tag}>${name ? ` ${name}` : ''}`
        )}">
          <span class="wp-layer-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m8 5-4 7 4 7"/><path d="m16 5 4 7-4 7"/></svg></span>
          <span class="wp-layer-name">${escapeHtml(name || node.tag)}</span>
          ${name ? `<span class="wp-layer-tag">${escapeHtml(node.tag)}</span>` : ''}
          ${slot ? `<span class="wp-layer-slot">${escapeHtml(slot)}</span>` : ''}
        </button>
        ${selected ? toolsHtml(node.id, host) : ''}
      </div>
      ${hasChildren && !collapsed ? `<div class="wp-layer-children" role="group">${childrenHtml(node, depth + 1, host)}</div>` : ''}
    </div>`;
}