/**
 * 内置示例插件：演示三种非顶栏插槽 —— 检查器页签、片段库分组、悬浮工具条按钮。
 *
 * 它的定位是「插件能做什么」的活样板，不承担编辑器内置功能：
 * - 检查器「结构」页签：显示选中节点从页面根到自身的路径与子树规模
 * - 片段库「快捷结构」分组：两个按钮，走内置命令 `element:insert`
 * - 悬浮工具条 `⊞`：在当前选中节点内部插入一个容器
 */
import type { EditorApp } from '../app';
import { definePlugin } from '../core/plugins';
import type { SlotContext } from '../core/slots';
import type { Node } from '../model/types';

export interface NotesPluginOptions {
  tabLabel?: string;
  railGroupLabel?: string;
  /** 是否注册悬浮工具条按钮 */
  floatButton?: boolean;
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** 从页面根走到目标节点，返回路径（找不到返回 null） */
function outlineOf(root: Node, id: string): { nodes: Node[]; depth: number } | null {
  const walk = (node: Node, trail: Node[]): Node[] | null => {
    const next = [...trail, node];
    if (node.kind === 'element') {
      if (node.id === id) return next;
      for (const child of node.children ?? []) {
        const hit = walk(child, next);
        if (hit) return hit;
      }
      for (const list of Object.values(node.slots ?? {})) {
        for (const child of list) {
          const hit = walk(child, next);
          if (hit) return hit;
        }
      }
    }
    return null;
  };
  const nodes = walk(root, []);
  if (!nodes) return null;
  return { nodes, depth: nodes.length - 1 };
}

function subtreeSize(node: Node): number {
  if (node.kind === 'text') return 1;
  let total = 1;
  for (const child of node.children ?? []) total += subtreeSize(child);
  for (const list of Object.values(node.slots ?? {})) for (const child of list) total += subtreeSize(child);
  return total;
}

const nodeLabel = (node: Node): string => (node.kind === 'text' ? '文本' : `<${node.tag}>`);

export const notesPlugin = definePlugin<EditorApp, NotesPluginOptions>({
  id: 'notes',
  name: '结构面板与快捷插入',
  version: '1.0.0',
  defaults: {
    tabLabel: '结构',
    railGroupLabel: '快捷结构',
    floatButton: true
  },
  init(editor, options) {
    const disposes: Array<() => void> = [];

    // 0) 插件自带样式：随插件启停，不进导出产物
    disposes.push(
      editor.addStyles(
        'notes',
        `.wp-slot-item[data-slot-item="outline"] .wp-note-hint { margin-top: 10px; font-style: italic; opacity: .62; }
         .wp-slot-item[data-slot-item="quick-blocks"] .wp-rail-group { letter-spacing: .02em; }`
      )
    );

    // 1) 检查器页签 —— app 负责画按钮，插件只给内容
    disposes.push(
      editor.addSlot({
        id: 'outline',
        slot: 'inspector-tab',
        order: 20,
        tab: {
          label: options.tabLabel ?? editor.t('结构'),
          title: editor.t('选中节点在页面树里的位置与子树规模'),
          needsSelection: true,
          body: (ctx: SlotContext<EditorApp>) => {
            const project = ctx.editor.currentProject();
            const page = project.pages.find((candidate) => candidate.id === ctx.pageId) ?? project.pages[0];
            const selected = page.root.children?.length ? findIn(page.root, ctx.selectedId) : null;
            const outline = ctx.selectedId ? outlineOf(page.root, ctx.selectedId) : null;
            if (!selected || !outline) {
              return `<p class="wp-empty-hint">${ctx.editor.t('选中一个节点，这里会显示它从页面根开始的路径。')}</p>`;
            }
            const trail = outline.nodes
              .slice(1)
              .map((node) => `<span class="wp-chip">${escapeHtml(nodeLabel(node))}</span>`)
              .join('<span class="wp-path-sep">›</span>');
            const ownSlot = selected.kind === 'element' ? Object.values(selected.slots ?? {}).reduce((sum, list) => sum + list.length, 0) : 0;
            return `
              <div class="wp-insp-rows">
                <div class="wp-row"><span class="wp-row-label">${ctx.editor.t('路径')}</span><span class="wp-path">${trail || `<span class="wp-chip">${ctx.editor.t('页面根')}</span>`}</span></div>
                <div class="wp-row"><span class="wp-row-label">${ctx.editor.t('深度')}</span><span class="wp-chip">${outline.depth}</span></div>
                <div class="wp-row"><span class="wp-row-label">${ctx.editor.t('子树节点')}</span><span class="wp-chip">${subtreeSize(selected)}</span></div>
                ${ownSlot ? `<div class="wp-row"><span class="wp-row-label">${ctx.editor.t('插槽内节点')}</span><span class="wp-chip">${ownSlot}</span></div>` : ''}
                <div class="wp-row"><span class="wp-row-label">${ctx.editor.t('兄弟位置')}</span><span class="wp-chip">${siblingIndex(page.root, selected) + 1}</span></div>
              </div>
              <p class="wp-empty-hint wp-note-hint">${ctx.editor.t('本页签由插件 {name} 提供，插件未启用时这里会消失。', { name: 'notes' })}</p>`;
          }
        }
      })
    );

    // 2) 片段库分组 —— 插件自己产出 section，用内置命令完成插入
    disposes.push(
      editor.addSlot({
        id: 'quick-blocks',
        slot: 'rail-group',
        order: 98,
        render: () => `
          <section class="wp-rail-sec" data-quick-sec="1">
            <div class="wp-rail-group">${escapeHtml(options.railGroupLabel ?? '快捷结构')} <span class="wp-chip">3</span></div>
            <div class="wp-el-grid">
              <button class="wp-el" type="button" data-quick-tag="section" title="插入一个区块">区块</button>
              <button class="wp-el" type="button" data-quick-tag="h2" title="插入一个标题">标题</button>
              <button class="wp-el" type="button" data-quick-tag="p" title="插入一个段落">段落</button>
            </div>
            <p class="wp-frag-empty">由插件注册的命令插入到画布末尾。</p>
          </section>`,
        mount: (host, ctx) => {
          const handler = (event: Event) => {
            const button = (event.target as HTMLElement).closest<HTMLElement>('[data-quick-tag]');
            if (!button) return;
            event.stopPropagation();
            const tag = button.dataset.quickTag ?? 'div';
            const result = ctx.editor.runCommand('element:insert', { tag });
            if (!result.ok) ctx.editor.notify(ctx.editor.t('插入失败：{reason}', { reason: result.error?.message ?? ctx.editor.t('未知原因') }));
          };
          host.addEventListener('click', handler);
          return () => host.removeEventListener('click', handler);
        }
      })
    );

    // 3) 悬浮工具条按钮 —— 在当前选中节点内部插入容器
    if (options.floatButton) {
      disposes.push(
        editor.addSlot({
          id: 'wrap',
          slot: 'float-bar',
          order: 6,
          button: {
            label: '⊞',
            title: '在选中节点内插入一个容器',
            onClick: (app, ctx) => {
              const id = ctx.selectedId;
              if (!id) return;
              const result = app.runCommand('element:insert', { tag: 'div', containerId: id });
              if (!result.ok) app.notify(ctx.editor.t('插入失败：{reason}', { reason: result.error?.message ?? ctx.editor.t('未知原因') }));
            }
          }
        })
      );
    }

    // 4) “⋯” 菜单项 —— 把当前页节点树的统计吐在顶栏提示里
    disposes.push(
      editor.addSlot({
        id: 'page-stats',
        slot: 'float-menu',
        order: 20,
        render: () => `<button type="button" data-note-stats="1">统计本页结构</button>`,
        mount: (host, ctx) => {
          const handler = (event: Event) => {
            if (!(event.target as HTMLElement).closest('[data-note-stats]')) return;
            // 不阻止冒泡：菜单容器收到后会自动收起
            const project = ctx.editor.currentProject();
            const page = project.pages.find((candidate) => candidate.id === ctx.pageId) ?? project.pages[0];
            ctx.editor.notify(ctx.editor.t('本页 {nodes} 个节点 · {blocks} 个顶层块', { nodes: subtreeSize(page.root), blocks: page.root.children?.length ?? 0 }));
          };
          host.addEventListener('click', handler);
          return () => host.removeEventListener('click', handler);
        }
      })
    );

    editor.onDestroy(() => {
      for (const dispose of disposes) dispose();
    });
  }
});

function findIn(node: Node, id: string | null): Node | null {
  if (!id) return null;
  if (node.kind === 'element' && node.id === id) return node;
  if (node.kind === 'text') return null;
  for (const child of node.children ?? []) {
    const hit = findIn(child, id);
    if (hit) return hit;
  }
  for (const list of Object.values(node.slots ?? {})) {
    for (const child of list) {
      const hit = findIn(child, id);
      if (hit) return hit;
    }
  }
  return null;
}

function siblingIndex(root: Node, target: Node): number {
  let found = -1;
  const visit = (node: Node) => {
    if (node.kind === 'text') return;
    const index = (node.children ?? []).findIndex((child) => child.id === target.id);
    if (index >= 0) {
      found = index;
      return;
    }
    for (const child of node.children ?? []) visit(child);
    for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
  };
  visit(root);
  return found;
}
