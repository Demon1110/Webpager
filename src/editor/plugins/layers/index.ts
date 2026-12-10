/**
 * 图层插件：检查器里的「图层」页签，页面结构的树形视图。
 *
 * 从内置的左栏「页面」面板搬过来，**唯一的展示入口就是这里**：
 *
 * 1. **视图是纯函数**（`tree.ts`），排序算法复用 `ui/layerDrag.ts`，插件自己不写模型；
 * 2. **写模型只走公开 API**（`moveNodeTo` / `canContain`），所以插件能被关掉，
 *    左栏页面面板也不再背着图层知识；
 * 3. **折叠状态归插件自己**，按节点 id 存内存，只影响展示，不写工程；
 * 4. `needsSelection: false`：没选中任何节点时也要能从这里点着选，
 *    与「结构」页签（必须选中）刻意不同。
 *
 * 宿主这样接（不上插件就没有图层树）：
 * ```ts
 * mountEditor(host, project, { plugins: [layersPlugin], pluginsOpts: { layers: { label: '图层' } } })
 * ```
 */
import type { EditorApp } from '../../app';
import { definePlugin } from '../../core/plugins';
import { bindLayerDrag, nudgeLayer, resolveLayerDrop, type LayerOrderPort } from '../../ui/layerDrag';
import { createLayerOrderPort } from '../../ui/layerOrder';
import { layerTreeHtml } from './tree';

export interface LayersPluginOptions {
  /** 检查器页签名，缺省「图层」 */
  label?: string;
  /** 页签悬停提示 */
  title?: string;
  /** 页签顺序；页签都在「属性」之后，缺省紧跟其后 */
  order?: number;
}

export const layersPlugin = definePlugin<EditorApp, LayersPluginOptions>({
  id: 'layers',
  name: '图层树',
  version: '1.0.0',
  defaults: {
    label: '图层',
    order: 10
  },
  init(editor, options) {
    const collapsed = new Set<string>();
    const port = createLayerOrderPort(editor);
    const disposes: Array<() => void> = [];

    // 检查器的正文自己有内边距，树再按左栏那套缩进就双重留白
    disposes.push(
      editor.addStyles(
        'layers',
        `.wp-slot-item[data-slot-item="layers"] .wp-layer-tree { padding: 0; }
         .wp-slot-item[data-slot-item="layers"] .wp-layer-empty { padding-left: 12px; }`
      )
    );

    disposes.push(
      editor.addSlot({
        id: 'layers',
        slot: 'inspector-tab',
        order: options.order ?? 10,
        tab: {
          label: options.label ?? editor.t('图层'),
          title: options.title ?? editor.t('页面结构：点选节点、上移下移、拖到任意节点'),
          // 空选中也能用：图层树本身就是选中的入口
          needsSelection: false,
          body: (ctx) => {
            const app = ctx.editor;
            const root = app.Nodes.root();
            if (root.kind !== 'element') return '';
            const page = app.currentProject().pages.find((item) => item.id === ctx.pageId);
            return layerTreeHtml(root, {
              t: (path, params) => app.t(path, params),
              selectedId: () => app.Selection.get(),
              isCollapsed: (id) => collapsed.has(id),
              rootTitle: page?.title ?? ''
            });
          }
        },
        mount: (host) => bindTree(host, editor, port, collapsed)
      })
    );

    editor.onDestroy(() => {
      for (const dispose of disposes) dispose();
    });
  }
});

/** 整块事件委托 + 行尾把手拖拽；返回解绑函数，页签重绘时不会累积监听 */
function bindTree(
  host: HTMLElement,
  editor: EditorApp,
  port: LayerOrderPort,
  collapsed: Set<string>
): () => void {
  const tree = host.querySelector<HTMLElement>('[data-layer-tree]');
  if (!tree) return () => {};

  const onClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const nudge = target.closest<HTMLElement>('[data-layer-nudge]');
    if (nudge?.dataset.layerNudge) {
      nudgeLayer(port, nudge.dataset.layerNudge, nudge.dataset.nudgeDir === 'up' ? -1 : 1);
      return;
    }
    const toggle = target.closest<HTMLElement>('[data-layer-toggle]');
    if (toggle?.dataset.layerToggle) {
      const id = toggle.dataset.layerToggle;
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      // 折叠是插件自己的状态，改完让自己这块重画，不动别的页签
      editor.refreshSlot('inspector-tab');
      return;
    }
    const row = target.closest<HTMLElement>('[data-layer-select]');
    if (row?.dataset.layerSelect) {
      editor.Selection.set(row.dataset.layerSelect);
      return;
    }
    if (target.closest('[data-layer-root]')) editor.Selection.clear();
  };
  tree.addEventListener('click', onClick);

  const unbindDrag = bindLayerDrag(tree, {
    canDrop: (draggedId, targetId, zone) => resolveLayerDrop(port, draggedId, targetId, zone) !== null,
    drop: (draggedId, targetId, zone) => {
      const spot = resolveLayerDrop(port, draggedId, targetId, zone);
      if (spot) port.move(draggedId, spot);
      else editor.notify(editor.t('这里放不了：目标不是能收子节点的容器'));
    }
  });

  return () => {
    tree.removeEventListener('click', onClick);
    unbindDrag();
  };
}