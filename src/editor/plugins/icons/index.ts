/**
 * 在左栏放一个「图标」面板：打开即浏览集合全部图标，输入框本地过滤，点一下插入页面。
 *
 * 设计取舍（对应 `grapesjs-icons` 的思路，但走本项目自己的插件机制）：
 *
 * 1. **默认浏览，不空等输入**。打开面板先拉 `mdi` 的**名字表**（`/collection?prefix=mdi`，只有名字，
 *    七千多个约 100KB），首屏再批量取 48 个图形；输入框改成**本地过滤**，边打边筛不发搜索请求。
 *    名字表在面板第一次真正显示时才拉，没打开过面板的宿主不会平白多一次请求。
 * 2. **图标就是素材**。插入产物是 `<img assetId>`，字节进素材库（SHA-256 去重 + IndexedDB / 远端 OSS），
 *    导出时按素材内联真字节。不做「存个 URL 让产物去外网取图」——那样导出物离线就散架。
 * 3. **不引 Iconify 运行时**。名字表、图形主体各一类 HTTP（见 `api.ts`），拼出的 `<svg>` 自包含。
 * 4. **颜色在本地替换**。`currentColor` 在 `<img>` 里没有继承上下文，而 Iconify 的批量 JSON 端点
 *    并不接受 `color` 参数（实测仍回 `currentColor`），所以由我们落地前把 `fill`/`stroke` 里的
 *    `currentColor` 换成选定颜色；同图标不同颜色 = 素材库里两条记录，去重只对「同色同尺寸」生效。
 * 5. **尺寸走节点属性**。`<img>` 带 `width/height`，导出前后都不跳版；需要响应式时再在样式面板改。
 * 6. **`全部集合` 退回服务端搜索**。全部集合没有名字表可列，只能输入即搜（`/search`）。
 *
 * 默认不启用；宿主这样接：
 * ```ts
 * mountEditor(host, project, { plugins: [iconsPlugin], pluginsOpts: { icons: { defaultColor: '#0f766e' } } })
 * ```
 */
import type { EditorApp } from '../../app';
import { definePlugin } from '../../core/plugins';
import { importSvgFile } from '../../assets/importAsset';
import { IconifyClient, type IconCacheTtl } from './api';
import { idbIconCache, memoryIconCache, type IconCacheStore } from './cache';
import { createIconPanel, type IconCollectionTab, type IconPanelHandle } from './panel';

export interface IconsPluginOptions {
  /** 左栏面板名（也可用于 i18n 覆盖） */
  label?: string;
  /** 面板在左栏图标条里的顺序；缺省排在「素材库」之后 */
  order?: number;
  /** Iconify 服务地址；指向自建代理时同时建议给 `fetchImpl` */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** 搜索一次展示多少个 */
  limit?: number;
  /** 集合下拉；前缀为空串表示「全部集合」（走服务端搜索，不能浏览） */
  collections?: IconCollectionTab[];
  /** 打开面板时默认浏览哪个集合 */
  defaultPrefix?: string;
  sizes?: number[];
  defaultSize?: number;
  defaultColor?: string;
  /** 是否在顶栏加一个「图标」按钮（点开面板并聚焦搜索框） */
  headerButton?: boolean;
  /** 持久缓存后端：`idb`（默认，不可用时自动退回内存）/ `memory` / `off` */
  cache?: 'idb' | 'memory' | 'off';
  /** IndexedDB 库名（改它等于让老缓存失效一次） */
  dbName?: string;
  /** 缓存过期天数（过期也会先用旧值，再后台刷新） */
  ttl?: IconCacheTtl;
  /** 直接注入缓存后端（测试或多标签共享） */
  store?: IconCacheStore;
}

const PANEL_ID = 'icons';
const ICON_GLYPH = `<svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><path d="M7.5 14 12 21H3z"/><circle cx="17" cy="17.5" r="3.5"/></svg>`;

/** 这些标签不能塞子节点（插入时上溯到能装东西的父级） */
const LEAF_TAGS = new Set(['img', 'input', 'br', 'hr', 'textarea', 'select', 'svg', 'path', 'video', 'audio']);

const DEFAULT_COLLECTIONS: IconCollectionTab[] = [
  { id: 'mdi', label: 'Material (mdi)' },
  { id: 'tabler', label: 'Tabler' },
  { id: 'lucide', label: 'Lucide' },
  { id: 'ph', label: 'Phosphor' },
  { id: 'heroicons', label: 'Heroicons' },
  { id: 'material-symbols', label: 'Material Symbols' },
  { id: 'simple-icons', label: 'Simple Icons（品牌）' },
  { id: '', label: '全部集合（搜索）' }
];

const STYLES = `
.wp-icons { display: flex; flex-direction: column; gap: 8px; padding: 2px 0 8px; }
.wp-icons-head { display: flex; gap: 6px; }
.wp-icons-search {
  flex: 1 1 auto; min-width: 0; height: 28px; padding: 0 8px;
  border: 1px solid var(--wp-border-soft); border-radius: var(--wp-radius-sm);
  background: #fff; font: inherit; font-size: 12px; color: var(--wp-fg);
}
.wp-icons-search:focus-visible { outline: 2px solid var(--wp-ring); outline-offset: -1px; }
.wp-icons-set, .wp-icons-size {
  height: 28px; padding: 0 4px; border: 1px solid var(--wp-border-soft);
  border-radius: var(--wp-radius-sm); background: #fff; font: inherit; font-size: 11.5px; color: var(--wp-fg);
}
.wp-icons-set { max-width: 128px; }
.wp-icons-opts { display: flex; align-items: center; gap: 12px; font-size: 11.5px; color: var(--wp-muted-fg); }
.wp-icons-opts label { display: inline-flex; align-items: center; gap: 4px; }
.wp-icons-color { width: 22px; height: 20px; padding: 0; border: 1px solid var(--wp-border-soft); border-radius: 4px; background: none; }
.wp-icons-status { margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--wp-muted-fg); }
.wp-icons-status[data-tone="ok"] { color: var(--wp-primary); }
.wp-icons-status[data-tone="error"] { color: var(--wp-danger); }
.wp-icons-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(34px, 1fr)); gap: 4px; }
.wp-icons-item {
  display: grid; place-items: center; aspect-ratio: 1 / 1; padding: 0;
  border: 1px solid transparent; border-radius: var(--wp-radius-sm);
  background: var(--wp-muted); cursor: pointer; color: var(--wp-fg);
}
.wp-icons-item:hover { border-color: var(--wp-primary); background: #fff; }
.wp-icons-item:focus-visible { outline: 2px solid var(--wp-ring); outline-offset: 1px; }
.wp-icons-item img { width: 18px; height: 18px; display: block; pointer-events: none; }
.wp-icons[data-busy="true"] .wp-icons-grid { opacity: .55; pointer-events: none; }
.wp-icons-more { width: 100%; justify-content: center; font-size: 11.5px; }
.wp-icons-more[hidden] { display: none; }
`;

export const iconsPlugin = definePlugin<EditorApp, IconsPluginOptions>({
  id: 'icons',
  name: '图标库（Iconify）',
  version: '1.0.0',
  defaults: {
    label: '图标',
    order: 8,
    limit: 48,
    collections: DEFAULT_COLLECTIONS,
    defaultPrefix: 'mdi',
    sizes: [16, 20, 24, 32, 40],
    defaultSize: 24,
    defaultColor: '#111827',
    headerButton: true
  },
  init(editor, options) {
    // 持久缓存默认落 IndexedDB：刷新、关标签再打开，名字表与已看过的图形都不用重拉
    const store =
      options.store ??
      (options.cache === 'off'
        ? memoryIconCache()
        : options.cache === 'memory'
          ? memoryIconCache()
          : idbIconCache({ dbName: options.dbName }));
    const client = new IconifyClient({
      baseUrl: options.baseUrl,
      fetchImpl: options.fetchImpl,
      store,
      ttl: options.ttl
    });
    const removeStyles = editor.addStyles('icons', STYLES);

    /** 插入到当前选中元素里；选中的是图片/表单控件这类装不下东西的，就放页面根 */
    const targetParent = (): string | undefined => {
      const selected = editor.Selection.get();
      if (!selected) return undefined;
      const node = editor.Nodes.get(selected);
      if (!node || node.kind !== 'element') return undefined;
      return LEAF_TAGS.has(node.tag.toLowerCase()) ? undefined : node.id;
    };

    const insertIcon = async (id: string, opts: { size: number; color: string }): Promise<string | null> => {
      if (!editor.mode.canWrite()) {
        editor.notify('只读模式下不能插入图标');
        return null;
      }
      const [icon] = await client.icons([id], { color: opts.color });
      if (!icon) throw new Error(`Iconify 上没有这个图标：${id}`);
      const markup = client.svg(icon, { size: opts.size });
      const result = await editor.Assets.add(
        importSvgFile(new File([markup], `${icon.prefix}-${icon.name}.svg`, { type: 'image/svg+xml' }))
      );
      const asset = result.asset;
      const alt = icon.name.replace(/^([a-z0-9]+-)?/i, '').replace(/-/g, ' ') || icon.name;
      if (asset.alt !== alt) editor.Assets.update(asset.id, { alt });
      const node = editor.Nodes.add('img', targetParent(), undefined, undefined, {
        assetId: asset.id,
        attrs: { alt, width: String(opts.size), height: String(opts.size) },
        classList: ['inline-block', 'align-middle'],
        name: `图标 ${icon.id}`
      });
      if (!node) {
        editor.notify('插入失败：当前位置不接受子节点，先选中一个容器');
        return null;
      }
      editor.Selection.set(node.id);
      editor.notify(result.deduped ? '这个图标已在素材库（按内容去重），已插入' : '已插入图标');
      return node.id;
    };

    const panel: IconPanelHandle = createIconPanel({
      client,
      collections: options.collections ?? DEFAULT_COLLECTIONS,
      sizes: options.sizes ?? [16, 20, 24, 32, 40],
      defaultSize: options.defaultSize ?? 24,
      defaultColor: options.defaultColor ?? '#111827',
      limit: options.limit ?? 48,
      defaultPrefix: options.defaultPrefix ?? 'mdi',
      onInsert: insertIcon
    });

    const open = (): void => {
      editor.setActivePanel(PANEL_ID);
      panel.focus();
    };

    // 同一块面板只挂一次；重绘时把同一个节点重新 append 回去（浏览位置与过滤词因此不丢）。
    // 名字表在「第一次真正显示到左栏」时才拉：没打开过面板的宿主不会平白多一次请求。
    editor.addPanel({
      id: PANEL_ID,
      label: options.label ?? '图标',
      icon: ICON_GLYPH,
      order: options.order ?? 8,
      render: () => {
        panel.ensureLoaded();
        return panel.element;
      }
    });

    editor.commands.register('icons:open', { label: '打开图标面板', run: () => open() });
    editor.commands.register('icons:search', {
      label: '搜索图标 id',
      run: (_app, args) => {
        const query = typeof args === 'string' ? args : ((args as { query?: string } | undefined)?.query ?? '');
        const prefix = (args as { prefix?: string } | undefined)?.prefix;
        const limit = (args as { limit?: number } | undefined)?.limit ?? options.limit;
        return client.search(query, { prefix, limit });
      }
    });
    editor.commands.register('icons:insert', {
      label: '按 id 插入图标',
      // 命令注册表只同步包一层 try/catch，异步失败会变成未捕获的 rejection，所以这里自己兜住
      run: async (_app, args): Promise<string | null> => {
        const payload = (args ?? {}) as { id?: string; size?: number; color?: string };
        if (!payload.id) {
          editor.notify('icons:insert 需要 { id: "mdi:home" }');
          return null;
        }
        try {
          return await insertIcon(payload.id, {
            size: payload.size ?? options.defaultSize ?? 24,
            color: payload.color ?? options.defaultColor ?? '#111827'
          });
        } catch (error) {
          editor.notify(`插入图标失败：${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      }
    });

    const removeButton =
      options.headerButton === false
        ? null
        : editor.addSlot({
            id: 'icons-open',
            slot: 'header',
            order: 12,
            button: {
              label: options.label ?? '图标',
              title: '从 Iconify 搜索并插入 SVG 图标',
              buttonClass: 'wp-btn',
              onClick: () => open()
            }
          });

    editor.onDestroy(() => {
      removeButton?.();
      editor.removePanel(PANEL_ID);
      removeStyles();
    });
  }
});

export default iconsPlugin;
export { IconifyClient, IconifyError, parseIconId } from './api';
export type { IconifyIcon, IconifySearchResult, IconCollection, IconCacheTtl } from './api';
export { idbIconCache, memoryIconCache } from './cache';
export type { IconCacheStore, IconCacheArea } from './cache';
export { createIconPanel } from './panel';
export type { IconPanelHandle, IconCollectionTab } from './panel';