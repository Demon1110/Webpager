/**
 * 内置示例插件：验证插件机制的六个能力——命令注册、顶栏插槽、事件订阅、可选依赖、
 * 插件自带样式（`addStyles`）、插槽就地刷新（`refreshSlot` + `update`）。
 *
 * 默认不启用（`plugins` 为空）；启用方式：
 * ```ts
 * mountEditor(host, project, { plugins: [statsPlugin], pluginsOpts: { stats: { label: '统计' } } })
 * ```
 */
import type { EditorApp } from '../app';
import { definePlugin } from '../core/plugins';

export interface StatsPluginOptions {
  label?: string;
  title?: string;
  /** 是否在每次改动后刷新按钮上的节点数（`editor:change` 已合并，可直接用） */
  live?: boolean;
}

export const statsPlugin = definePlugin<EditorApp, StatsPluginOptions>({
  id: 'stats',
  name: '节点统计',
  version: '1.2.0',
  // `notes` 属于可选依赖：存在就排在它后面，不在也不影响本插件
  optionalRequires: ['notes'],
  defaults: {
    label: '统计',
    title: '查看当前页节点数与插件状态',
    live: true
  },
  init(editor, options) {
    const label = options.label ?? '统计';
    // 插件自带样式：随插件启停，不进导出产物
    const removeStyles = editor.addStyles(
      'stats',
      `.wp-slot-item[data-slot-item="stats"] button { font-variant-numeric: tabular-nums; }`
    );

    let suffix = '';
    const paint = (host: HTMLElement) => {
      const button = host.querySelector<HTMLButtonElement>('button');
      if (!button) return;
      button.textContent = `${label} ${editor.nodeCount()}${suffix}`;
    };

    const removeButton = editor.addSlot({
      id: 'stats',
      slot: 'header',
      order: 10,
      button: {
        label: label,
        title: options.title,
        buttonClass: 'wp-btn',
        onClick: (app) => {
          const records = app.getPluginRecords();
          const ready = records.filter((record) => record.status === 'ready').length;
          const rest = records.filter((record) => record.status !== 'ready');
          const previous = app.getPluginHistory().runs[1];
          const lastRun = previous
            ? ` · 上次 ${previous.records.filter((record) => record.status !== 'ready').length} 个异常`
            : '';
          app.notify(`节点 ${app.nodeCount()} · 插件 ${ready} 就绪${rest.length ? ` / ${rest.length} 跳过或失败` : ''}${lastRun}`);
        }
      },
      // 首次渲染与每次重绘都走同一段就地刷新，不必自己找 DOM 节点
      mount: (host) => paint(host),
      update: (host) => paint(host)
    });

    editor.commands.register('stats:report', {
      label: '输出节点统计',
      run: (app) => ({ nodes: app.nodeCount(), selection: app.getSelectionId(), plugins: app.getPluginRecords() })
    });

    let offChange: (() => void) | null = null;
    if (options.live) {
      offChange = editor.on('editor:change', (change) => {
        // `change.count` 是本合并窗口内真实改动次数（拖拽时通常远大于 1）
        suffix = change.count > 1 ? `·${change.count}改` : '';
        editor.refreshSlot('header');
      });
    }

    editor.onDestroy(() => {
      removeButton();
      removeStyles();
      offChange?.();
    });
  },
  hooks: {
    ready(editor) {
      editor.emit('plugin:stats:ready', { nodes: editor.nodeCount() });
    }
  }
});
