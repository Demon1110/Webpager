/**
 * 编辑器外壳（三栏工作台）：片段库 / 画布 / 检查器。
 * 所有写操作都过 `applyCommand()`；画布是节点树的投影，不反向读 DOM。
 */
import { BlockManagerApi } from './api/blocks';
import { CanvasManager } from './api/canvas';
import { CommandsApi } from './api/commands';
import { DeviceFacade } from './api/devices';
import { ModalManager } from './api/modal';
import { NodeManager } from './api/nodes';
import { ProjectManager } from './api/project';
import { SelectionManager } from './api/selection';
import { StyleRuleManager } from './api/styles';
import { ThemeManager } from './api/theme';
import { TraitManager } from './api/traits';
import { UndoManager } from './api/undo';
import { AssetRepository } from './assets/assetRepository';
import { idbBlobStore, memoryBlobStore } from './assets/blobStore';
import { importBitmapFile, importSvgFile } from './assets/importAsset';
import { authoredAlt, collectExternalImages, fetchExternalImage, MAX_LOCALIZE_IMAGES } from './assets/localizeImages';
import { CanvasSpotRegistry, clampInto, type SpotReason } from './canvas/spots';
import type { CrdtSync } from './collab/bridge';
import type { PresenceChannel } from './collab/presence';
import { applyCommand, type Command, type Patch } from './commands/patch';
import { ChangeCoalescer, type CoalescedChange } from './core/changes';
import { CommandRegistry } from './core/commands';
import { resolveEditorConfig, type EditorConfig, type ResolvedEditorConfig } from './core/config';
import { EffectPipeline, type Granularity } from './core/effects';
import { EventBus } from './core/events';
import { applyHistoryEntry, HistoryStack, type HistoryEntry } from './core/history';
import { I18n } from './core/i18n';
import { KeymapRegistry } from './core/keymaps';
import { Lifecycle, type LifecycleStage } from './core/lifecycle';
import { ModeMachine, type EditorMode } from './core/mode';
import { PluginManager, type PluginHistory, type PluginRecord } from './core/plugins';
import { SlotRegistry, type SlotContext, type SlotItem } from './core/slots';
import type { SyncBridge } from './core/sync';
import { DragController, type DragPayload } from './dnd/dragController';
import { bindCanvasDragSource } from './dnd/dragSource';
import { exportProject, zipExport } from './export/exportProject';
import { CodeGeneratorRegistry } from './export/generators';
import { createComponentInstance } from './fragments/componentInstance';
import { createFragmentFromHtml, createFragmentFromTemplate } from './fragments/createFromHtml';
import { addCustomFragment, loadCustomFragments, removeCustomFragment } from './fragments/customStore';
import { expandFragment } from './fragments/expand';
import { templateHtmlFromNode } from './fragments/fromNodes';
import { BlockManager, type BlockCategory, type LibraryItemInput } from './fragments/library';
import { allFragments, fragmentIds, fragmentsCss, getFragment, setCustomFragments } from './fragments/registry';
import { collectFingerprint, driftRows, type FingerprintEntry } from './geometry/fingerprint';
import { DEFAULT_MESSAGES } from './i18n/messages';
import { collectAssetUsage, resolveImageTarget } from './model/imageTarget';
import { AssetManager } from './model/assets';
import { createComponentRegistry, type ComponentCapabilities, type ComponentTypeDefinition } from './model/components';
import { componentBlocks, registerDefaultComponents } from './model/defaultComponents';
import { DeviceManager, type DeviceBreakpoint } from './model/devices';
import { PageManager } from './model/pages';
import {
    bumpSanitizeStats,
    cloneSubtree,
    createElementNode,
    createEmptyProject,
    findNode,
    locateNode,
    newNodeId,
    pathOf,
    resolvePath
} from './model/project';
import {
    declsToText,
    genericRulesCss,
    isValidSelector,
    nodeRuleDeclMap,
    nodeSelectorOf,
    parseDecls,
    ruleIdOf,
    ruleValueOf,
    setDecl,
    type StyleRule
} from './model/styleSheet';
import {
    applyPreset,
    DEFAULT_THEME,
    getPreset,
    getThemeValue,
    matchPreset,
    normalizeTheme,
    sanitizeThemeField,
    SCHEMES,
    setThemeValue,
    THEME_PRESETS,
    type SiteTheme,
    type ThemeFieldKind,
    type ThemeScheme
} from './model/theme';
import { THEME_TOGGLE_CLASS } from './model/themeSwitch';
import { countNodes as countTreeNodes } from './model/treeIterator';
import type { AnimSpec, Breakpoint, ElementNode, Node, Page, PageNode, PasteWarning, Project, PropValue, SiteMeta, SpacingToken, StyleIntent } from './model/types';
import { defaultAnim, MOTION_JS } from './motion/motion';
import { defaultParsePipeline, type ParsePipeline } from './parse/pipeline';
import { buildOverrideCss, collectClassNames, renderNode, type RenderContext } from './render/renderNode';
import { probeTailwindRuntime, type RuntimeMode } from './runtime/probe';
import type { ImportResult } from './storage/projectIO';
import { downloadProject, importProject, projectFileName, serializeProject } from './storage/projectIO';
import { ProjectStore } from './storage/projectStore';
import { BOOLEAN_ATTRS, isValidAttrName, registerTraits, type AttrField } from './style/attrsSchema';
import { registerBuiltinControls, StyleControlRegistry, type StyleControl } from './style/controls';
import { registerCssFields, registerCssGroup, type CssField } from './style/cssProps';
import { baseCss, buildBaseCss, preflightLayer } from './styles/base';
import { generateUtilityCss, mountTailwindRuntime, type TailwindRuntimeHandle } from './tailwind/runtime';
import { bindAssetUrlIntake } from './ui/assetIntake';
import { CanvasView, type CanvasPayload } from './ui/canvas';
import { HEADER_ACTION_IDS, HeaderView, type HeaderActionId } from './ui/header';
import { bindInlineText } from './ui/inlineText';
import { ICON } from './ui/icons';
import {
    elementInspectorHtml,
    elementPropsInspectorHtml,
    emptyInspectorHtml,
    inspectorTabsHtml,
    pluginInspectorHtml
} from './ui/inspector';
import { attrsHtml, bindAttrs, type AttrsHost } from './ui/inspector-sections/attrs';
import { createAttrsHost } from './ui/inspector-sections/attrsWrite';
import { bindClasses, classesHtml, type ClassesHost } from './ui/inspector-sections/classes';
import { bindCssPanel, cssPanelHtml, type CssHost } from './ui/inspector-sections/css';
import { bindImageSection } from './ui/inspector-sections/image';
import { bindText, soleTextChild, textHtml, type TextHost } from './ui/inspector-sections/text';
import { imagePickerHtml } from './ui/imagePicker';
import { initLayout, layoutSplittersHtml, mountLayoutResizers } from './ui/layoutResizer';
import { applyModeChrome, clearModeChrome } from './ui/modeChrome';
import { bindSelectionA11y } from './ui/announcer';
import { showDrawer, showToast } from './ui/overlays';
import { createCollabLayer, type CollabLayer } from './ui/collabLayer';
import { PagesView } from './ui/pages';
import { PanelManager, type PanelButton, type PanelRenderContext, type RailPanel, type RailPanelInput } from './ui/panels';
import { RailView } from './ui/rail';
import { sitePanelHtml } from './ui/sitePanel';
import { createSiteThemeDrawer, siteThemeSummaryHtml, type SiteThemeDrawer } from './ui/siteTheme';
import { HEADING_LABELS, resolveColorPreview, SCHEME_LABEL, SCHEME_OPTIONS, WEIGHT_OPTIONS } from './ui/themeTokens';
import { cssEscape, escapeAttr, escapeHtml, hexColorOf } from './util/escape';
import { normalizePath, validate } from './validate/validators';

/** 类名 token 里已经设置了该档隐藏（`sm:hidden` 之类），面板要提示冲突 */
function classHiddenBps(node: ElementNode, table: DeviceBreakpoint[]): Breakpoint[] {
  return table.map((device) => device.id).filter((bp) => node.classList.includes(`${bp}:hidden`));
}

/** 工程里是否有 Tailwind / 自定义类名（受限模式据此拒绝导入） */
function hasTailwindClasses(project: Project): boolean {
  const visit = (node: Node): boolean => {
    if (node.kind === 'text') return false;
    if (node.classList.some((name) => name.trim() !== '')) return true;
    if ((node.children ?? []).some((child) => visit(child))) return true;
    for (const list of Object.values(node.slots ?? {})) if (list.some((child) => visit(child))) return true;
    return false;
  };
  return project.pages.some((page) => visit(page.root));
}

/**
 * 画布尺寸档：`auto` 自适应 + 设备管理器里的每一档。
 * 不再写死 375/768/1024/1280 —— 宿主 / 插件注册的设备会自动出现在顶栏。
 */
interface ViewportPreset {
  id: string;
  label: string;
  icon?: string;
  width: number;
  height?: number;
}

function viewportPresets(table: DeviceBreakpoint[]): ViewportPreset[] {
  return [
    { id: 'auto', label: '自适应', width: 0 },
    ...table.map((device) => ({
      id: device.id,
      label: device.label ?? '',
      icon: device.icon,
      width: device.width,
      height: device.height && device.height > 0 ? device.height : undefined
    }))
  ];
}

/** 提交选项：合并窗口、静默（不进撤销栈） */
export interface CommitOptions {
  /** 同 key 且在窗口内的连续提交合并成一步；例如连续改字号传 `font-size:<nodeId>` */
  mergeKey?: string;
  /** 合并窗口（ms），默认 1200 */
  mergeWindowMs?: number;
  /** 只落盘与重绘，不进撤销栈（迁移、批量导入、插件程序化改动） */
  silent?: boolean;
  /** 目标页面，缺省为当前页；远端命令回放时要显式指定（可能不是当前页） */
  pageId?: string;
  /** 远端命令：不发回同步通道（防回环），且一律不进撤销栈 */
  remote?: boolean;
}

/** 编辑器对外事件表：插件与宿主都靠它挂钩，不依赖内部私有方法 */
export interface EditorEventMap extends Record<string, unknown[]> {
  'editor:init': [EditorApp];
  'editor:beforeLoad': [EditorApp];
  'editor:load': [EditorApp];
  'editor:ready': [EditorApp];
  /** 运行时模式变化（§6.3）：探针判定后广播，宿主可据此提示或禁用入口 */
  'editor:runtime-mode': [RuntimeMode];
  'editor:render': [{ pageId: string; selectedId: string | null }];
  'editor:select': [{ id: string | null; previous: string | null; tag: string | null }];
  'editor:change': [CoalescedChange];
  /** 运行模式切换（edit / readonly / preview）：宿主据此换自己的按钮态 */
  'editor:mode': [{ mode: EditorMode; writable: boolean }];
  'editor:destroy': [EditorApp];
  'editor:error': [{ context: string; error: Error }];
  'editor:plugin-error': [{ context: string; error: Error }];
  /** 节点进入 / 离开节点树（提交补丁后广播，撤销重做同样触发） */
  'editor:node-inserted': [{ node: Node; componentType: string | null; pageId: string }];
  'editor:node-removed': [{ node: Node; componentType: string | null; pageId: string }];
  /** 页面增删改与切换（`Pages` API 与界面操作共用同一组出口） */
  'editor:page-added': [{ page: Page; pageId: string }];
  'editor:page-removed': [{ page: Page; pageId: string }];
  'editor:page-updated': [{ page: Page; pageId: string }];
  'editor:page-selected': [{ pageId: string; previous: string | null }];
  /** 命令状态变化：界面按钮据此切高亮（`type: 'run' | 'stop' | 'state'`） */
  'command:state': [{ type: string; id: string; active: boolean }];
}

export class EditorApp {
  private project: Project;
  private selectedPageId: string;
  /** 解析后的配置（功能开关、插件清单、错误出口） */
  private readonly config: ResolvedEditorConfig<EditorApp>;
  /** 界面文案：`editor.i18n.t(key)` / `addMessages` / `setLocale` */
  readonly i18n: I18n;
  /** 事件总线：内部模块与插件共用 */
  readonly events: EventBus<EditorEventMap> = new EventBus<EditorEventMap>();
  /** 页面管理器（GrapesJS `editor.Pages` 的对应物）：增删改查 + 切换，全部带撤销 */
  readonly Pages: PageManager;
  /** 素材库（GrapesJS `Assets` 的对应物）：上传 / 列表 / 删除 / 插入图片 */
  readonly Assets: AssetManager;
  /** 撤销管理器（GrapesJS `UndoManager`）：状态 / undo / redo / clear / onChange */
  readonly Undo: UndoManager;
  /** 选中管理器（GrapesJS `select / getSelected`） */
  readonly Selection: SelectionManager;
  /** 画布 / 视口（GrapesJS `Canvas`）：取画布、切设备、量尺寸、重绘 */
  readonly Canvas: CanvasManager;
  /** 通用弹窗（GrapesJS `Modal`）：`open({ title, content, actions })` */
  readonly Modal: ModalManager;
  /** 站点主题（Global Styles）：按路径读写 + 预设 */
  readonly Theme: ThemeManager;
  /** 页面 / 全局样式集（GrapesJS `CssComposer` 的一部分） */
  readonly Styles: StyleRuleManager;
  /** Trait 字段注册表 + 节点属性读写 */
  readonly Traits: TraitManager;
  /** 节点树读写（GrapesJS `Components` 的树操作） */
  readonly Nodes: NodeManager;
  /** 设备 / 预览档（GrapesJS `Devices`） */
  readonly Devices: DeviceFacade;
  /** 片段库查询（GrapesJS `Blocks`） */
  readonly Blocks: BlockManagerApi;
  /** 工程数据无头导入导出（GrapesJS `getProjectData / loadProjectData`） */
  readonly Project: ProjectManager;
  /** 命令门面：`editor.Commands.run(id, args)` 不用自己传 editor */
  readonly Commands: CommandsApi<EditorApp>;
  /** 命令注册表：插件注册动作，界面按 id 调用 */
  readonly commands: CommandRegistry<EditorApp> = new CommandRegistry<EditorApp>();
  /** 快捷键注册表：`'⌘+z, ctrl+z'` 多绑定，handler 可直接写命令 id */
  readonly keymaps: KeymapRegistry<EditorApp> = new KeymapRegistry<EditorApp>();
  /** 属性控件注册表：插件注册新控件（四向间距 / 阴影 / 渐变…），字段写 type 即可用 */
  readonly styleControls: StyleControlRegistry<EditorApp> = new StyleControlRegistry<EditorApp>();
  /** 粘贴解析管线：pre / doc / post 三段可插，净化是其中默认的一段 */
  readonly parse: ParsePipeline = defaultParsePipeline;
  /** 画布叠加层注册表（选中工具条 / 菜单锚点 / 将来的间距手柄） */
  readonly spots: CanvasSpotRegistry<EditorApp> = new CanvasSpotRegistry<EditorApp>();
  /** 代码生成器注册表：导出时额外产物（robots.txt / sitemap.xml / 预渲染页…） */
  readonly generators: CodeGeneratorRegistry = new CodeGeneratorRegistry();
  /** 生命周期状态机：created → init → beforeLoad → load → ready → destroyed */
  readonly lifecycle: Lifecycle = new Lifecycle();
  /** 插件管理器 */
  readonly plugins: PluginManager<EditorApp>;
  /** UI 插槽注册表：插件往顶栏 / 检查器页签 / 片段库分组 / 悬浮工具条里塞东西 */
  readonly slots: SlotRegistry<EditorApp> = new SlotRegistry<EditorApp>();
  /** `editor:change` 合并器：拖拽等连续改动只广播一次 */
  private readonly changes: ChangeCoalescer;
  /** 各插槽当前的卸载函数，重绘前先拆旧监听 */
  private slotDisposers: Record<string, Array<() => void>> = {};
  /** 插件注入的 `<style>`，按 id 覆盖，销毁时统一移除 */
  private readonly styleTags = new Map<string, HTMLStyleElement>();
  /** 销毁回调（倒序执行，插件在此清理自己的监听与 DOM） */
  private readonly destroyCallbacks: Array<() => void> = [];
  /** 首次 ready 后 resolve；插件可 await 它做延迟初始化 */
  readonly ready: Promise<void>;
  private selectedId: string | null = null;
  /** 上一次已广播的选中，用来把选中变化变成 `editor:select` 事件 */
  private emittedSelection: string | null = null;
  /** 右侧检查器页签：`theme` / `element` / 插件页签（`plugin:<id>`） */
  private inspectorTab: string = 'element';
  /** 用户手动点过页签后，不再跟随选中自动切 */
  private inspectorTabManual = false;
  /** 左栏图层树里被折叠的节点 id；默认全展开 */
  private readonly layerCollapsed = new Set<string>();
  /** 当前页面设置抽屉打开的页面；null = 未打开 */
  private drawerPageId: string | null = null;
  private siteThemeUi?: SiteThemeDrawer;
  /** 上一次检查器面对的节点，用来判断“是不是换了选中对象”从而自动切页签 */
  private lastInspectedId: string | null = null;
  /** 上一次已滚进可视区的节点，避免每次 render 都跳 */
  private revealedId: string | null = null;
  /** 运行模式（状态机）：edit / readonly / preview，写入口统一问它 */
  readonly mode: ModeMachine;
  /** 撤销 / 重做栈：条目结构见 `core/history.ts`，这里只负责「怎么应用」 */
  private readonly history = new HistoryStack();
  /** 提交后的副作用（落盘 / 重绘 / 广播 / 按钮态），顺序由 `order` 决定 */
  private readonly effects: EffectPipeline<EditorApp>;
  private readonly runtime: TailwindRuntimeHandle;
  /** 上一次写进 `<style data-wp-base>` 的文本，用来跳过无变化的重复写入 */
  private baseText = '';
  /** 存档编排：后端可换（IndexedDB / localStorage / 远端 / 宿主自定义），带防抖与降级 */
  private readonly store: ProjectStore<Project>;
  private readonly assetBytes = new Map<string, Uint8Array>();
  /** 素材字节仓库：IndexedDB 持久化 + 内容指纹去重 + 可选远端上传（见 assets/assetRepository） */
  private readonly assetRepo: AssetRepository;
  /** 资产字节 → object URL 缓存（画布与素材库缩略图共用，删素材 / 销毁时 revoke） */
  private readonly assetUrls = new Map<string, string>();
  /** 图片“更换”目标节点：弹窗里等用户上传或从素材库选一张后直接替换 */
  private imageReplaceTarget: string | null = null;
  private readonly drag: DragController;
  private offCanvasDrag: (() => void) | null = null;
  /** 画布内双击改字的绑定（`ui/inlineText.ts`） */
  private offInlineText: (() => void) | null = null;
  private viewport = 0;
  /** 当前画布尺寸档：`auto` 或设备管理器里的设备 id */
  private viewportId = 'auto';

  /** 正在抓外链图，避免导出按钮连点重复下载 */
  private localizing = false;
  /** `withSilent` 的嵌套深度：>0 时提交不入撤销栈 */
  private silentDepth = 0;
  /** `batch()` 的嵌套深度：>0 时提交只排队重绘 */
  private batchDepth = 0;
  /** 批量期间攒下的重绘粒度 */
  private batchPending: Granularity | null = null;
  /** 画布预览的深浅状态：`switch` 模式下点切换按钮只改它，不动工程主题 */
  private previewDark = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
  /** 受限模式（§6.3）：Tailwind 运行时探针失败后置 `restricted`，意图全落覆盖类 */
  private runtimeMode: RuntimeMode = 'normal';
  /** 设备表变更订阅的注销函数 */
  private offDevices: () => void = () => undefined;
  private offPanels: () => void = () => undefined;

  private readonly canvas: HTMLElement;
  private readonly inspector: HTMLElement;
  /** 本实例的浮层容器：弹窗 / 抽屉 / 悬浮条 / 拖拽残影都挂这里，不直接 `document.body`。
   * 原来全挂 body 且用 `document.querySelector` 找，同页第二个编辑器会删掉第一个的弹窗。 */
  private readonly portal: HTMLElement;
  /** 抽屉（报告/设置右侧滑出层）的 teardown，换内容或销毁时调用 */
  private drawerCleanup: (() => void) | null = null;
  /** 协作接缝：为空表示单机模式（默认） */
  private syncBridge: SyncBridge | null = null;
  /** CRDT 协作通道（可合并的那条；与 syncBridge 互不影响，宿主二选一） */
  private crdt: CrdtSync | null = null;
  /** 协作可视化（冲突框 + 择一面板 + 在线成员）；由 attachCrdt / attachPresence 懒建 */
  private collabLayer: CollabLayer | null = null;
  /** presence 通道：在线状态与协同光标；为空表示没接 */
  private presence: PresenceChannel | null = null;
  private presenceOff: (() => void) | null = null;
  private conflictsOff: (() => void) | null = null;
  /** 顶栏视图：工程名 / 撤销重做 / 导入导出 / 状态文本 */
  private readonly header: HeaderView;
  /** 页面视图：页面页签 + 导航编辑器 */
  private readonly pagesView: PagesView;
  /** 左栏视图：图标条 / 片段库 / 素材库 / 元素栅格 / 搜索 */
  private readonly rail: RailView;
  /** 画布视图：HTML 落 DOM、明暗预览、断点标记、选中态滚动 */
  private readonly canvasView: CanvasView;
  /** 画布上的悬浮工具条（GrapesJS 式），常驻 body，随选中节点定位 */
  private floatBar: HTMLElement | null = null;
  private floatMenu: HTMLElement | null = null;

  /**
   * 本编辑器自己的设备表。
   *
   * 以前读的是 `model/devices.ts` 的模块级单例——同页两个编辑器会共享同一张表，
   * 一个注册自定义断点，另一个的顶栏也会冒出这一档。现在每个实例一份。
   */
  private readonly deviceTable = new DeviceManager();

  /** 本编辑器自己的左栏面板表（图标条 + 面板内容 + 面板按钮），同样不再共用单例 */
  private readonly panelTable = new PanelManager();
  /** 左栏内容区是否收起为纯图标条：点当前图标两次由 `bindChrome` 切换 */
  private railCollapsed = false;
  /**
   * 本编辑器自己的组件类型表：内置元素类型 + 基础块 + 插件注册的类型。
   * 以前读 `model/components.ts` 的单例，同页两个编辑器会共用一份类型表。
   */
  private readonly componentTable = createComponentRegistry();

  /**
   * 本编辑器自己的片段库分类与条目（GrapesJS `editor.Blocks` 的底层）。
   * 条目里的组件块现算自本实例的 `componentTable`，插件条目也存在这里，
   * 所以两个编辑器不再共享同一批分类与插件片段。
   */
  private readonly blockTable = new BlockManager(undefined, {
    components: () => componentBlocks(this.componentTable)
  });

  constructor(private readonly root: HTMLElement, project: Project, config: EditorConfig<EditorApp> = {}) {
    this.config = resolveEditorConfig<EditorApp>(config);
    // 样式全部挂在 `.wp-app` 上；宿主不该被要求「记得加这个 class」
    this.root.classList.add('wp-app');
    this.mode = new ModeMachine(this.config.mode);
    // 内置元素类型与基础块灌进本实例的组件表（不能靠模块加载时的副作用，那是单例的）
    registerDefaultComponents(this.componentTable);
    // 内置文案包打底，宿主 / 插件的 messages 覆盖同名键
    this.i18n = new I18n({ locale: this.config.locale, messages: {...DEFAULT_MESSAGES} });
    for (const [locale, messages] of Object.entries(this.config.messages)) this.i18n.addMessages(locale, messages);
    document.documentElement.lang = this.config.locale;
    this.portal = Object.assign(document.createElement('div'), { className: 'wp-portal' });
    document.body.append(this.portal);
    this.store = new ProjectStore<Project>({
      adapter: this.config.storage.adapter,
      remote: this.config.storage.remote,
      debounceMs: this.config.storage.debounceMs,
      onStore: this.config.storage.onStore,
      onLoad: this.config.storage.onLoad
    });
    this.plugins = new PluginManager<EditorApp>(this, {
      events: this.events,
      persistence: this.config.pluginPersistence,
      onError: (error, context) => this.reportError(error, context)
    });
    this.changes = new ChangeCoalescer((change) => this.events.emit('editor:change', change), this.config.change);
    this.effects = new EffectPipeline<EditorApp>({
      onError: (message, error) =>
        this.reportError(error instanceof Error ? error : new Error(String(error)), message)
    });
    this.registerBuiltinEffects();
    this.project = project;
    this.selectedPageId = project.pages[0].id;
    // 素材字节默认落 IndexedDB（刷新不丢），按 SHA-256 去重；配了远端就上传换 URL
    const assetOptions = this.config.assets;
    this.assetRepo = new AssetRepository({
      store: assetOptions.persist === false ? memoryBlobStore() : idbBlobStore({ dbName: assetOptions.dbName }),
      remote: assetOptions.remote ?? null
    });
    this.Assets = new AssetManager({
      getAssets: () => this.project.assets,
      commit: (mutate) => {
        mutate(this.project.assets);
        this.persist();
        this.renderRail();
      },
      setBytes: (id, bytes) => this.assetBytes.set(id, bytes),
      getBytes: (id) => this.assetBytes.get(id) ?? null,
      dropBytes: (id) => this.dropAssetBytes(id),
      insertNode: (id) => this.insertAssetNode(id),
      usage: (id) => this.assetUsage(id),
      notify: (text) => this.toast(text),
      refresh: () => {
        this.renderRail();
        this.renderCanvas();
      }
    }, this.assetRepo);
    this.Assets.bindPreview((id) => this.assetSrcById(id));
    this.Undo = new UndoManager({
      canUndo: () => this.history.canUndo,
      canRedo: () => this.history.canRedo,
      depth: () => ({ undo: this.history.undoDepth, redo: this.history.redoDepth }),
      undo: () => this.undo(),
      redo: () => this.redo(),
      clear: () => {
        this.history.clear();
        this.renderHistoryButtons();
      }
    });
    this.Selection = new SelectionManager({
      get: () => this.selectedId,
      set: (nodeId) => {
        if (nodeId === null) {
          if (this.selectedId === null) return true;
          this.selectedId = null;
          this.revealedId = null;
          this.render();
          return true;
        }
        if (nodeId === this.page().root.id || !this.nodeOf(nodeId)) return false;
        this.selectedId = nodeId;
        this.revealedId = null;
        this.render();
        return true;
      }
    });
    // 选中变化播报：读屏用户拿不到描边和工具条，只有这句话能告诉他们「现在选了什么」。
    // 订阅随实例存活即可，销毁时 Selection 一起丢。
    bindSelectionA11y({
      root: this.root,
      subscribe: (listener) => {
        this.Selection.onChange(listener);
      },
      pageRoot: () => this.page().root,
      t: (path, params) => this.t(path, params)
    });
    this.Canvas = new CanvasManager({
      frame: () => this.canvas,
      device: () => this.viewportId,
      setDevice: (id) => this.setApiViewport(id),
      refresh: () => this.renderCanvas(),
      size: () => {
        const rect = this.canvas.getBoundingClientRect();
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
      }
    });
    this.Modal = new ModalManager();
    this.Modal.setHost(this.portal);
    this.Theme = new ThemeManager({
      get: () => normalizeTheme(this.project.theme),
      commit: (mutate) => this.commitTheme(mutate),
      reset: () => this.commitTheme(() => structuredClone(DEFAULT_THEME))
    });
    this.Styles = new StyleRuleManager({
      pageRules: () => this.page().styles ?? [],
      globalRules: () => this.project.globalStyles ?? [],
      commit: (label, next) => this.commitStyles(label, next)
    });
    this.Traits = new TraitManager({
      getAttr: (nodeId, key) => {
        const node = this.nodeOf(nodeId);
        return node && node.kind === 'element' ? node.attrs[key] ?? null : null;
      },
      setAttr: (nodeId, key, value) => {
        const node = this.nodeOf(nodeId);
        if (!node || node.kind !== 'element' || !isValidAttrName(key)) return false;
        this.updateNode(nodeId, (clone) => {
          const next = { ...clone.attrs };
          if (value === false) delete next[key];
          else if (value === true) next[key] = BOOLEAN_ATTRS.has(key) ? '' : 'true';
          else next[key] = String(value);
          clone.attrs = next;
        });
        return true;
      },
      removeAttr: (nodeId, key) => {
        const node = this.nodeOf(nodeId);
        if (!node || node.kind !== 'element' || !(key in node.attrs)) return false;
        this.updateNode(nodeId, (clone) => {
          const next = { ...clone.attrs };
          delete next[key];
          clone.attrs = next;
        });
        return true;
      }
    });
    this.Nodes = new NodeManager({
      root: () => this.page().root,
      get: (id) => this.nodeOf(id),
      pathOf: (id) => this.pathOf(id),
      locationOf: (id) => {
        const location = this.locationOf(id);
        return location ? { parentId: location.parentId, index: location.index, slot: location.slot } : null;
      },
      insert: (node, parentId, slot, index) => this.insertApiNode(node, parentId, slot, index),
      remove: (id) => this.removeApiNode(id),
      update: (id, mutate) => {
        const node = this.nodeOf(id);
        if (!node || node.kind !== 'element') return false;
        this.updateNode(id, mutate);
        return true;
      },
      move: (id, parentId, slot, index) => this.moveApiNode(id, parentId, slot, index),
      clone: (node) => cloneSubtree(node)
    });
    this.Devices = new DeviceFacade({
      getAll: () => this.deviceTable.getAll(),
      add: (device) => {
        const dispose = this.deviceTable.add(device);
        this.persistCustomDevices();
        return () => {
          dispose();
          this.persistCustomDevices();
        };
      },
      update: (id, patch) => {
        const ok = this.deviceTable.update(id, patch);
        if (ok) this.persistCustomDevices();
        return ok;
      },
      remove: (id) => {
        const ok = this.deviceTable.remove(id);
        if (ok) this.persistCustomDevices();
        return ok;
      },
      breakpoints: () => this.deviceTable.breakpoints(),
      onChange: (listener) => this.deviceTable.onChange(listener),
      getSelected: () => this.viewportId,
      setSelected: (id) => this.setApiViewport(id)
    });
    this.Blocks = new BlockManagerApi(this.componentTable, this.blockTable);
    this.Project = new ProjectManager({
      current: () => this.project,
      serialize: () => serializeProject(this.project),
      importRaw: (raw) => this.validateApiProject(raw),
      validate: (project) => this.validateApiProject(project),
      apply: (project) => this.applyProject(project),
      download: () => ({ blob: downloadProject(this.project), fileName: projectFileName(this.project) })
    });
    this.Commands = new CommandsApi<EditorApp>({ registry: this.commands, editor: this });
    this.Pages = new PageManager({
      getPages: () => this.project.pages,
      getSelectedId: () => this.selectedPageId,
      commit: (mutate) => this.commitSnapshot('pages', () => mutate(this.project.pages)),
      selectPage: (id) => this.selectPage(id),
      emit: (type, payload) => this.events.emit(type, payload)
    });
    setCustomFragments(loadCustomFragments());
    // 宿主配置里的自定义设备先注册，顶栏分段控件才能带上它们（必须在 shell 之前）
    for (const device of this.config.devices) this.deviceTable.add(device);
    // 视图只拿到窄端口（读状态 / 发意图），不认识 EditorApp 的私有状态
    this.header = new HeaderView({
      t: (path, params) => this.t(path, params),
      projectName: () => this.project.name,
      renameProject: (name) => {
        this.project.name = name || '未命名站点';
        this.persist();
        this.setStatus(this.t('header.saved'));
      },
      canUndo: () => this.history.canUndo,
      canRedo: () => this.history.canRedo,
      undo: () => this.undo(),
      redo: () => this.redo(),
      canClearPage: () => (this.page().root.children?.length ?? 0) > 0,
      clearPage: () => this.clearPage(),
      openPaste: () => this.openPasteDialog(),
      importJson: () => this.must<HTMLInputElement>('#wp-file-json').click(),
      exportJson: () => {
        downloadBlob(downloadProject(this.project), projectFileName(this.project));
        this.toast('工程 JSON 已导出');
      },
      exportSite: () => void this.exportSite(),
      fingerprint: () => void this.runFingerprint()
    });
    this.pagesView = new PagesView({
      t: (path, params) => this.t(path, params),
      currentPageId: () => this.page().id,
      selectPage: (id) => this.Pages.select(id),
      nav: () => this.project.nav,
      commitNav: (mutate) => this.commitSnapshot('nav', mutate, true),
      toast: (text) => this.toast(text)
    });
    this.rail = new RailView({
      t: (path, params) => this.t(path, params),
      root: () => this.root,
      categories: () => this.blockTable.getCategories(),
      itemsOf: (categoryId) => this.blockTable.itemsByCategory(categoryId),
      fragmentCount: () => allFragments().length,
      panels: () => this.panelTable.getPanels(),
      activePanel: () => this.panelTable.getActivePanel(),
      customPaneHtml: (panel, pending) => this.customPanelHtml(panel, pending),
      slotHtml: () => this.slots.html('rail-group', this.slotContext('rail-group')),
      mountSlots: (container) => this.mountSlot('rail-group', container),
      itemById: (id) => this.blockTable.item(id),
      categoryOpen: (id) => this.blockTable.getCategory(id)?.open ?? true,
      assets: () => this.Assets.list(),
      assetSrc: (id) => this.assetSrcById(id),
      assetUsageCount: (id) => this.assetUsage(id).count
    });
    this.root.innerHTML = this.shell();
    initLayout(this.root, this.config.layout);
    this.canvas = this.must<HTMLElement>('#wp-canvas');
    this.inspector = this.must<HTMLElement>('#wp-inspector');
    this.canvasView = new CanvasView({
      t: (path, params) => this.t(path, params),
      root: () => this.root,
      payload: () => this.canvasPayload(),
      emptyHint: () => `<div class="wp-canvas-empty">${this.t('从左侧拖一个片段到这里开始搭建页面')}</div>`,
      applyRuntimeClasses: (names) => this.runtime.replace(names),
      selectedId: () => this.selectedId,
      revealedId: () => this.revealedId,
      markRevealed: (id) => {
        this.revealedId = id;
      },
      scheme: () => this.theme().scheme,
      previewDark: () => this.previewDark,
      frame: () => {
        const preset = viewportPresets(this.deviceTable.getAll()).find((item) => item.id === this.viewportId);
        return {
          id: this.viewportId,
          width: preset?.width ?? this.viewport,
          height: preset?.height ?? 0,
          media: this.deviceTable.get(this.viewportId)?.media ?? ''
        };
      },
      afterRender: () => {
        this.header.updateHistory();
        this.refreshSpots('frame');
      }
    });
    this.header.mount(this.root);

    this.baseText = buildBaseCss(this.project.theme);
    injectBaseCss(document, this.baseText);
    this.runtime = mountTailwindRuntime(document);
    this.drag = new DragController({
      canvas: this.canvas,
      layer: this.portal,
      pathOf: (nodeId) => this.pathOf(nodeId),
      findNode: (nodeId) => this.nodeOf(nodeId),
      scrollEl: () => this.root.querySelector<HTMLElement>('.wp-stage-scroll'),
      rootInfo: () => ({ id: this.page().root.id, count: this.page().root.children?.length ?? 0 }),
      canDragNode: (nodeId) => this.componentTable.can(this.nodeOf(nodeId), 'draggable'),
      canDropInto: (nodeId) => {
        // 页面根永远可以接收块；其余容器必须是已注册且 droppable 的组件
        if (nodeId === this.page().root.id) return true;
        return this.componentTable.can(this.nodeOf(nodeId), 'droppable');
      },
      onDrop: (payload, target) => this.drop(payload, target),
      onCancel: (reason) => {
        // 拖出画布 / 失焦：明确告诉用户「没放成」，而不是静默消失
        if (reason === 'outside') this.toast('松手的位置放不了，已取消这次拖动');
      },
      onDragStateChange: (active) => {
        this.canvas.dataset.dragging = String(active);
        this.floatBar?.classList.toggle('is-dragging', active);
        if (active) this.hideFloatMenu();
      }
    });

    this.bindChrome();
    // 设备表是全局单例：注册 / 删除 / 改宽高后，顶栏尺寸控件与检查器一起刷新
    this.offDevices = this.deviceTable.onChange(() => this.refreshViewportPresets());
    // 面板是运行时注册：插件 addPanel / addButton 后左栏自动重绘
    this.offPanels = this.panelTable.onChange(() => this.renderRail());
    registerBuiltinControls(this.styleControls);
    this.registerBuiltinSpots();
    this.registerBuiltinCommands();
    this.registerBuiltinKeymaps();
    this.commands.onEvent((event) => this.events.emit('command:state', event));
    // 命令状态变化时刷新面板按钮高亮（只在真有命令按钮时重绘）
    this.events.on('command:state', () => {
      if (this.panelTable.getPanels().some((panel) => panel.buttons.some((button) => button.command))) this.renderRail();
    });
    this.applyFeatureFlags();
    this.syncModeChrome();
    // 模式变化要落到 DOM：只读/预览下光拦 API 不够，用户还得看得出「现在不能改」
    this.mode.onChange(() => this.syncModeChrome());
    this.lifecycle.advance('init');
    this.events.emit('editor:init', this);
    this.renderRail();
    this.render();
    // 插件在 init 之后、加载工程之前激活（与 GrapesJS 的 initModules → plugins → onLoad 同序）
    this.ready = this.boot();
  }

  /** 启动序列：插件 → beforeLoad → 读存档 → load → ready */
  private async boot(): Promise<void> {
    await this.plugins.activate(this.config.plugins, this.config.pluginsOpts);
    if (this.lifecycle.is('destroyed')) return;
    this.lifecycle.advance('beforeLoad');
    this.events.emit('editor:beforeLoad', this);
    await this.plugins.runHook('beforeLoad');
    if (this.config.storage.autoRestore) await this.restore();
    // 字节不在工程 JSON 里：从 IndexedDB 回填，画布 / 缩略图才不是一片空白
    if (!this.lifecycle.is('destroyed')) await this.Assets.hydrate();
    if (this.lifecycle.is('destroyed')) return;
    this.lifecycle.advance('load');
    this.events.emit('editor:load', this);
    await this.plugins.runHook('load');
    // 工程数据到位后重绘一次顶栏插槽：插件在 init 时读到的还是空工程，
    // 否则按钮上的节点数会一直停在初始值，直到用户第一次改动才更新。
    if (!this.lifecycle.is('destroyed')) this.paintSlot('header');
    this.lifecycle.advance('ready');
    this.events.emit('editor:ready', this);
    await this.plugins.runHook('ready');
    // 探针放在 ready 之后：此时画布已渲染一次，运行时 style 也已注入
    if (!this.lifecycle.is('destroyed')) await this.detectRuntime();
  }

  // ---------- 对外 API ----------

  /** 订阅编辑器事件，返回取消订阅函数 */
  on<K extends keyof EditorEventMap & string>(event: K, handler: (...args: EditorEventMap[K]) => void): () => void {
    return this.events.on(event, handler);
  }

  once<K extends keyof EditorEventMap & string>(event: K, handler: (...args: EditorEventMap[K]) => void): () => void {
    return this.events.once(event, handler);
  }

  off<K extends keyof EditorEventMap & string>(event: K, handler: (...args: EditorEventMap[K]) => void): void {
    this.events.off(event, handler);
  }

  /** 广播自定义事件（插件之间通信）；命名请带前缀，避免与内置事件撞名 */
  emit(event: string, ...args: unknown[]): void {
    this.events.emit(event, ...args);
  }

  get state(): LifecycleStage {
    return this.lifecycle.current;
  }

  getConfig(): ResolvedEditorConfig<EditorApp> {
    return this.config;
  }

  /** 当前编辑器状态快照（插件 / 宿主调试与条件判断用） */
  getState(): {
    projectName: string;
    runtimeMode: RuntimeMode;
    pageId: string;
    pagePath: string;
    selectedId: string | null;
    selectedTag: string | null;
    device: string;
    nodeCount: number;
    pageCount: number;
    canUndo: boolean;
    canRedo: boolean;
    undoDepth: number;
    redoDepth: number;
    modalOpen: boolean;
  } {
    const selected = this.selectedId ? this.nodeOf(this.selectedId) : null;
    return {
      projectName: this.project.name,
      runtimeMode: this.runtimeMode,
      pageId: this.page().id,
      pagePath: this.page().path,
      selectedId: this.selectedId,
      selectedTag: selected && selected.kind === 'element' ? selected.tag : null,
      device: this.viewportId,
      nodeCount: this.Nodes.getAll().length,
      pageCount: this.project.pages.length,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoDepth: this.history.undoDepth,
      redoDepth: this.history.redoDepth,
      modalOpen: this.Modal.isOpen()
    };
  }

  /** 运行时改组件类型能力（`draggable / copyable / removable / styleable / layerable`） */
  setComponentCapabilities(typeId: string, patch: Partial<ComponentCapabilities>): boolean {
    return this.componentTable.updateCapabilities(typeId, patch);
  }

  getPluginRecords(): PluginRecord[] {
    return this.plugins.list();
  }

  /** 上次及更早几次启动的插件激活快照（来自 localStorage，刷新后仍可查） */
  getPluginHistory(): PluginHistory {
    return this.plugins.history();
  }

  /** 按 id 运行已注册命令，结果对象带 ok/error，不抛错 */
  runCommand(id: string, args?: unknown) {
    return this.commands.run(id, this, args);
  }

  /** 各命令当前激活态，界面渲染按钮高亮时用 */
  commandStates(): Record<string, boolean> {
    return this.commands.states(this);
  }

  /** 注册属性控件（插件入口）；返回取消注册 */
  registerStyleControl(id: string, control: StyleControl<EditorApp>, options: { override?: boolean } = {}): () => void {
    if (!this.styleControls.register(id, control, options)) return () => undefined;
    return () => this.styleControls.unregister(id);
  }

  /** 注册 CSS 字段（`type` 指向已注册控件）；默认立刻重绘检查器 */
  registerCssFields(fields: CssField[], options: { override?: boolean; refresh?: boolean } = {}): void {
    registerCssFields(fields, options);
    if (options.refresh !== false && this.selectedId) this.renderInspector();
  }

  /** 注册设备（插件 / 宿主用）：顶栏尺寸档、隐藏档勾选、导出媒体查询自动带上；可带自定义宽高 */
  registerDevice(device: DeviceBreakpoint): () => void {
    const dispose = this.deviceTable.add(device);
    this.refreshViewportPresets();
    return () => {
      dispose();
      this.refreshViewportPresets();
    };
  }

  /** 断点档的展示名（查本编辑器的设备表：`label` 带预览宽度） */
  private breakpointLabel(bp: string): string {
    const device = this.deviceTable.get(bp);
    return device ? `${device.label || bp} ${device.width}` : bp;
  }

  /** 当前设备表（含内置种子档与自定义档），宽高与媒体条件都在里面 */
  getDevices(): DeviceBreakpoint[] {
    return this.deviceTable.getAll();
  }

  /** 注册一个片段库条目（插件用）；`category` 可给分类 id 或 `{ id, label, open }`，不存在会自动建分类 */
  registerLibraryItem(input: LibraryItemInput): () => void {
    const dispose = this.blockTable.registerItem(input);
    this.renderRail();
    return () => {
      dispose();
      this.renderRail();
    };
  }

  /** 新增 / 更新一个片段库分类（GrapesJS `blockManager.add(id, { label, open })` 的对应物） */
  addBlockCategory(input: { id: string; label?: string; open?: boolean; order?: number }): BlockCategory {
    const category = this.blockTable.addCategory(input);
    this.renderRail();
    return category;
  }

  removeBlockCategory(id: string): boolean {
    const ok = this.blockTable.removeCategory(id);
    if (ok) this.renderRail();
    return ok;
  }

  /** 当前分类列表（含默认展开状态） */
  getBlockCategories(): BlockCategory[] {
    return this.blockTable.getCategories();
  }

  /** 运行时设置某分类的展开状态（写回工程，和用户点三角一致） */
  setBlockCategoryOpen(id: string, open: boolean): void {
    if (!this.blockTable.setCategoryOpen(id, open)) return;
    this.project.libraryOpen = { ...(this.project.libraryOpen ?? {}), [id]: open };
    this.persist();
    this.renderRail();
  }

  /**
   * 新增 / 更新左栏面板（对应 GrapesJS `editor.Panels.addPanel({ id, label, visible, buttons })`）。
   * 传 `render` 就自带 HTML；只传 `buttons` 就渲染成按钮列。内置 `library` / `elements` 不可删除。
   */
  addPanel(input: RailPanelInput): RailPanel {
    return this.panelTable.addPanel(input);
  }

  removePanel(id: string): boolean {
    return this.panelTable.removePanel(id);
  }

  getPanels(): RailPanel[] {
    return this.panelTable.getPanels();
  }

  getPanel(id: string): RailPanel | null {
    return this.panelTable.getPanel(id);
  }

  setPanelVisible(id: string, visible: boolean): boolean {
    return this.panelTable.setPanelVisible(id, visible);
  }

  /** 左侧图标条切换：同一时刻只显示一块面板内容（片段 / 素材 / 插件面板各自独立） */
  setActivePanel(id: string): boolean {
    const ok = this.panelTable.setActivePanel(id);
    // 通过 API 切面板时总是展开内容区；再次点击当前图标收起由 bindChrome 单独处理
    if (ok) this.setRailCollapsed(false);
    return ok;
  }
  /** 收起 / 展开左栏内容区，只留图标条；纯 UI 状态，不写工程也不入撤销栈 */
  private setRailCollapsed(collapsed: boolean): void {
    this.railCollapsed = collapsed;
    this.root.classList.toggle('is-rail-collapsed', collapsed);
    const main = this.root.querySelector<HTMLElement>('.wp-rail-main');
    if (main) main.hidden = collapsed;
  }

  getActivePanel(): RailPanel | null {
    return this.panelTable.getActivePanel();
  }

  /**
   * 新增一个左侧「分类」（= 图标条上的一个新 tab）。内部与 `addPanel` 同一套注册表：
   * 传 `icon` / `render` / `buttons` 即可，创建后默认只加图标，不抢当前面板。
   */
  addPanelCategory(input: RailPanelInput): RailPanel {
    return this.panelTable.addPanel(input);
  }

  removePanelCategory(id: string): boolean {
    return this.panelTable.removePanel(id);
  }

  getPanelCategories(): RailPanel[] {
    return this.panelTable.getPanels();
  }

  /** 面板加按钮（GrapesJS `panel.get('buttons').add({...})`）：命令优先，其次 `onClick` */
  addPanelButton(panelId: string, button: PanelButton): PanelButton | null {
    return this.panelTable.addButton(panelId, button);
  }

  removePanelButton(panelId: string, buttonId: string): boolean {
    return this.panelTable.removeButton(panelId, buttonId);
  }

  getPanelButton(panelId: string, buttonId: string): PanelButton | null {
    return this.panelTable.getButton(panelId, buttonId);
  }

  /** 手动切按钮高亮；有 `command` 的按钮渲染时以命令 `isActive()` 为准 */
  setPanelButtonActive(panelId: string, buttonId: string, active: boolean): boolean {
    return this.panelTable.setButtonActive(panelId, buttonId, active);
  }

  /** GrapesJS 风格入口：`editor.Keymaps.add / get / getAll / update / remove`，与 `editor.keymaps` 同一实例 */
  get Keymaps(): KeymapRegistry<EditorApp> {
    return this.keymaps;
  }

  /**
   * 注册组件类型（GrapesJS `Components.addType` 的对应物）：标记识别、默认属性、
   * 能力开关、生命周期钩子，全部作用在普通节点上，不引入第二套结构。
   */  registerComponentType(definition: ComponentTypeDefinition, options: { override?: boolean } = {}): boolean {
    const ok = this.componentTable.register(definition, options);
    if (ok) {
      const category = definition.block?.category;
      if (category && typeof category !== 'string') {
        this.blockTable.addCategory({ id: category.id, label: category.label, open: category.open });
      }
      // 新类型可能命中现有节点：补打标后重绘
      for (const page of this.project.pages) this.componentTable.recognize(page.root);
      this.renderRail();
      this.render();
    }
    return ok;
  }

  unregisterComponentType(id: string): boolean {
    const ok = this.componentTable.unregister(id);
    if (ok) this.renderRail();
    return ok;
  }

  /** 已注册的组件类型（插件可据此判断是否已有同名类型） */
  getComponentTypes(): ComponentTypeDefinition[] {
    return this.componentTable.list();
  }

  /** 节点当前识别到的类型（没有则 null） */
  componentTypeOf(nodeId: string): ComponentTypeDefinition | null {
    const node = this.nodeOf(nodeId);
    return node?.kind === 'element' ? this.componentTable.resolve(node) : null;
  }

  /** 给某标签（或 `*`）追加 trait 字段，面板下次渲染即生效 */
  registerTraits(tag: string, fields: AttrField[], options: { override?: boolean; refresh?: boolean } = {}): void {
    registerTraits(tag, fields, options);
    if (options.refresh !== false && this.selectedId) this.renderInspector();
  }

  /** 注册属性分组（面板按 `CSS_GROUPS` 顺序渲染） */
  registerCssGroup(meta: { id: string; label: string }, options: { override?: boolean; refresh?: boolean } = {}): void {
    registerCssGroup(meta, options);
    if (options.refresh !== false && this.selectedId) this.renderInspector();
  }

  // ---------- 插槽 ----------

  private slotContext(slot: string): SlotContext<EditorApp> {
    // 选中 / 页 / 页签都做成 getter：插槽挂载时只快照一次，点击时必须读到最新值
    const app = this;
    const ctx = { editor: this, slot } as unknown as SlotContext<EditorApp>;
    Object.defineProperties(ctx, {
      selectedId: { get: () => app.selectedId, enumerable: true },
      pageId: { get: () => app.selectedPageId, enumerable: true },
      tab: { get: () => app.inspectorTab, enumerable: true }
    });
    return ctx;
  }

  /**
   * 注册一个 UI 插槽项（顶栏 / 检查器页签 / 片段库分组 / 悬浮工具条与菜单）。
   * 返回移除函数；注册时若编辑器已渲染，会自动重绘对应区域。
   */
  addSlot(item: SlotItem<EditorApp>): () => void {
    const dispose = this.slots.register(item);
    if (!this.lifecycle.is('destroyed') && this.lifecycle.atLeast('init')) this.paintSlot(item.slot);
    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      dispose();
      if (!this.lifecycle.is('destroyed')) this.paintSlot(item.slot);
    };
  }

  /** 按插槽名重绘它的宿主；未知插槽忽略（宿主插件可自行在 mount 里处理） */
  private paintSlot(name: string): void {
    if (name === 'header') {
      const host = this.root.querySelector<HTMLElement>('#wp-header-slot');
      if (!host) return;
      host.innerHTML = this.slots.html('header', this.slotContext('header'));
      this.mountSlot('header', host);
      return;
    }
    if (name === 'rail-group') {
      this.renderRail();
      return;
    }
    if (name === 'inspector-tab') {
      this.renderInspector();
      return;
    }
    if (name === 'float-bar') {
      this.rebuildFloatBar();
      return;
    }
    if (name === 'float-menu') {
      if (this.floatMenu) this.rebuildFloatMenu();
    }
  }

  /** 挂载插槽并记住卸载函数；同一插槽重复挂载会先拆旧的 */
  private mountSlot(name: string, container: HTMLElement | null): void {
    this.unmountSlot(name);
    const ctx = this.slotContext(name);
    this.slotDisposers[name] = [this.slots.mount(name, container, ctx)];
    // 重绘后的就地刷新（插件可用它同步计数/文案，不必重建结构）
    this.slots.update(name, container, ctx);
  }

  /**
   * 重绘某个插槽的宿主并重新挂载（含 `update` 刷新）。
   * 插件在数据变化后想同步自己的插槽内容时调它，不必碰私有方法。
   */
  refreshSlot(slot: SlotItem<EditorApp>['slot']): void {
    if (this.lifecycle.is('destroyed')) return;
    this.paintSlot(slot);
  }

  /**
   * 注入插件样式：同 id 后注册覆盖先注册，销毁时自动移除。
   * 样式只作用于编辑器外壳（不会进入导出产物），但仍建议用 `.wp-` 前缀或 `[data-slot-item]` 限定。
   */
  addStyles(id: string, css: string): () => void {
    const key = id.trim();
    if (!key) throw new Error('插件样式必须有 id');
    this.styleTags.get(key)?.remove();
    const tag = document.createElement('style');
    tag.dataset.wpPluginStyle = key;
    tag.textContent = css;
    document.head.appendChild(tag);
    this.styleTags.set(key, tag);
    return () => {
      if (this.styleTags.get(key) !== tag) return;
      tag.remove();
      this.styleTags.delete(key);
    };
  }

  private unmountSlot(name: string): void {
    for (const dispose of this.slotDisposers[name] ?? []) dispose();
    delete this.slotDisposers[name];
  }

  /**
   * 顶栏扩展点：追加一个按钮，返回移除函数。
   *
   * - `icon` 传原始 SVG 字符串（可直接用 `ICON.xxx`），`label` 是图标缺失时的可见文字；
   *   两者都有时视觉只显示图标，`label` / `title` 仍用于 aria 与悬停提示；两者不能都为空。
   * - `order` 只调整自定义按钮之间的顺序（越小越靠前）；内建按钮位置固定在其前面。
   * - `danger` 给按钮加危险态配色；`visible` 控制首次是否显示。
   * - 内建动作 id（`undo` / `redo` / `clearPage` / `paste` / `import` / `exportProject` /
     `fingerprint` / `exportSite`）保留，不允许自定义按钮占用。
   */
  addHeaderButton(action: {
    id: string;
    label?: string;
    icon?: string;
    title?: string;
    order?: number;
    danger?: boolean;
    visible?: boolean;
    onClick: (editor: EditorApp) => void;
  }): () => void {
    const label = action.label?.trim() ?? '';
    const icon = action.icon?.trim() ?? '';
    if (!label && !icon) throw new Error(`顶栏按钮 ${action.id} 必须提供 icon 或 label`);
    if ((HEADER_ACTION_IDS as readonly string[]).includes(action.id)) {
      throw new Error(`顶栏按钮 id ${action.id} 与内建动作冲突`);
    }
    return this.addSlot({
      id: action.id,
      slot: 'header',
      order: action.order,
      visible: action.visible ?? true,
      button: {
        label,
        icon,
        title: action.title,
        danger: action.danger,
        buttonClass: 'wp-btn',
        onClick: (editor) => action.onClick(editor)
      }
    });
  }

  /**
   * 动态显示 / 隐藏顶栏按钮。支持内建动作 id 与 `addHeaderButton` 注册的 id；
   * 内建按钮只切 `hidden`，自定义按钮重绘 `header` 插槽。
   */
  setHeaderButtonVisible(id: string, visible: boolean): boolean {
    if ((HEADER_ACTION_IDS as readonly string[]).includes(id)) {
      return this.header.setActionVisible(id as HeaderActionId, visible);
    }
    const found = this.slots.setVisible('header', id, visible);
    if (found) this.refreshSlot('header');
    return found;
  }

  /** 注册销毁回调（插件清理监听/按钮用），返回取消注册函数 */
  onDestroy(callback: () => void): () => void {
    this.destroyCallbacks.push(callback);
    return () => {
      const index = this.destroyCallbacks.indexOf(callback);
      if (index >= 0) this.destroyCallbacks.splice(index, 1);
    };
  }

  /** 轻提示：插件向用户反馈的唯一推荐入口 */
  notify(text: string): void {
    this.toast(text);
  }

  getSelectionId(): string | null {
    return this.selectedId;
  }

  /** 当前页节点总数（含文本节点） */
  nodeCount(): number {
    const count = (node: Node): number =>
      node.kind === 'text' ? 1 : 1 + (node.children ?? []).reduce((sum, child) => sum + count(child), 0);
    return count(this.page().root);
  }

  currentProject(): Project {
    return this.project;
  }

  /** 释放资源；销毁后不再响应渲染与事件 */
  destroy(): void {
    if (this.lifecycle.is('destroyed')) return;
    this.offCanvasDrag?.();
    this.offCanvasDrag = null;
    this.offInlineText?.();
    this.offInlineText = null;
    this.offDevices();
    this.offPanels();
    void this.plugins.runHook('destroy');
    for (const callback of [...this.destroyCallbacks].reverse()) {
      try {
        callback();
      } catch (error) {
        this.reportError(error instanceof Error ? error : new Error(String(error)), 'destroy-callback');
      }
    }
    this.destroyCallbacks.length = 0;
    for (const url of this.assetUrls.values()) URL.revokeObjectURL(url);
    this.assetUrls.clear();
    this.lifecycle.advance('destroyed');
    this.events.emit('editor:destroy', this);
    // 丢弃挂起的编辑器变更（此时插件已拿到 destroy，不该再收到 change）
    this.changes.cancel();
    for (const name of Object.keys(this.slotDisposers)) this.unmountSlot(name);
    this.slots.clear();
    for (const tag of this.styleTags.values()) tag.remove();
    this.styleTags.clear();
    this.hideFloatMenu();
    // 协作订阅跟着实例走：通道本身归宿主，这里只解自己的订阅、摘掉面板
    this.presenceOff?.();
    this.presenceOff = null;
    this.conflictsOff?.();
    this.conflictsOff = null;
    this.collabLayer?.dispose();
    this.collabLayer = null;
    this.spots.destroy();
    this.floatBar?.remove();
    this.floatBar = null;
    this.Modal.destroy();
    this.drawerCleanup?.();
    this.portal.remove();
    this.events.clear();
    this.commands.clear();
    this.keymaps.clear();
    this.plugins.clear();
    this.root.innerHTML = '';
    // 宿主容器要恢复原样：留下来的 `.wp-app` 会让宿主页面继续吃到编辑器样式，
    // `data-wp-mode` / `aria-readonly` 则会让读屏以为这块还是只读编辑器
    this.root.classList.remove('wp-app');
    clearModeChrome(this.root);
  }

  /**
   * 内置命令：插件不必碰私有方法，用命令 id 就能插入元素、选中节点、切检查器页签。
   * 命名前缀 `element:` / `node:` / `fragment:` / `inspector:` / `project:`。
   */
  private registerBuiltinCommands(): void {
    this.commands.register('element:insert', {
      label: '插入空元素',
      run: (_editor, args) => {
        const payload =
          typeof args === 'string' ? { tag: args } : ((args ?? {}) as { tag?: string; containerId?: string; index?: number });
        const tag = payload.tag?.trim();
        if (!tag) return false;
        const containerId = payload.containerId ?? this.page().root.id;
        if (!this.pathOf(containerId)) return false;
        this.insertElement(tag, containerId, undefined, payload.index);
        return true;
      }
    });

    this.commands.register('component:insert', {
      label: '插入组件块',
      run: (_editor, args) => {
        const payload = typeof args === 'string' ? { type: args } : ((args ?? {}) as { type?: string; containerId?: string; index?: number });
        const typeId = payload.type?.trim();
        const containerId = payload.containerId ?? this.page().root.id;
        if (!typeId || !this.componentTable.get(typeId)?.templateHtml || !this.pathOf(containerId)) return false;
        this.insertComponent(typeId, containerId, payload.index);
        return true;
      }
    });

    this.commands.register('fragment:insert', {
      label: '插入片段',
      run: (_editor, args) => {
        const id = typeof args === 'string' ? args : (args as { fragmentId?: string } | undefined)?.fragmentId;
        if (!id || !getFragment(id)) return false;
        this.insertFragment(id, this.page().root.id, undefined);
        return true;
      }
    });

    this.commands.register('node:select', {
      label: '选中节点',
      run: (_editor, args) => {
        const id = typeof args === 'string' ? args : (args as { id?: string } | undefined)?.id;
        if (!id || !this.nodeOf(id)) return false;
        this.selectedId = id;
        this.revealedId = null;
        this.render();
        return true;
      }
    });

    this.commands.register('node:delete', {
      label: '删除选中节点',
      run: () => {
        if (!this.selectedId) return false;
        this.removeNode(this.selectedId);
        return true;
      }
    });

    this.commands.register('node:duplicate', {
      label: '复制选中节点',
      run: () => {
        if (!this.selectedId) return false;
        this.duplicateNode(this.selectedId);
        return true;
      }
    });

    this.commands.register('inspector:tab', {
      label: '切换检查器页签',
      run: (_editor, args) => {
        const tab = typeof args === 'string' ? args : (args as { tab?: string } | undefined)?.tab;
        if (!tab || tab === this.inspectorTab) return false;
        if ((tab === 'element' || tab === 'props') && !this.selectedId) return false;
        this.inspectorTab = tab;
        this.renderInspector();
        return true;
      }
    });

    this.commands.register('project:flush', {
      label: '立刻广播挂起的改动',
      run: () => {
        this.changes.flush();
        return true;
      }
    });

    // 有状态命令的示例：画布深浅是个开关，按钮高亮直接读 `isActive()`
    this.commands.register('canvas:dark-toggle', {
      label: '切换画布深浅',
      isActive: () => this.canvas.dataset.wpScheme === 'dark',
      run: () => {
        this.toggleCanvasScheme();
        return true;
      },
      stop: () => {
        this.toggleCanvasScheme();
      }
    });
  }

  /**
   * 内置快捷键：全部走注册表，插件可以覆盖同名 id，也可以在输入框外抢键。
   * 命令型的直接写命令 id（`node:delete`），逻辑型的写成函数。
   */
  private registerBuiltinKeymaps(): void {
    this.keymaps.register('history:undo', ['⌘+z', 'ctrl+z'], () => this.undo());
    this.keymaps.register('history:redo', ['⌘+shift+z', 'ctrl+shift+z', 'ctrl+y'], () => this.redo());
    this.keymaps.register('node:delete', ['delete', 'backspace'], () => {
      if (this.selectedId) this.removeNode(this.selectedId);
    });
    this.keymaps.register('node:duplicate', ['⌘+d', 'ctrl+d'], () => {
      if (this.selectedId) this.duplicateNode(this.selectedId);
    });
    this.keymaps.register('selection:clear', ['escape'], () => {
      // 弹层/抽屉打开时先让它们自己处理 Esc
      if (this.portal.querySelector('.wp-modal-overlay') || this.portal.querySelector('.wp-drawer')) return;
      this.hideFloatMenu();
      this.selectedId = null;
      this.render();
    });
  }

  /** 按功能开关隐藏入口（示例：嵌进别处时只保留画布与导出） */
  private applyFeatureFlags(): void {
    const { features } = this.config;
    const toggle = (selector: string, enabled: boolean) => {
      for (const el of this.root.querySelectorAll<HTMLElement>(selector)) el.hidden = !enabled;
    };
    toggle('#wp-paste', features.pasteFragment);
    toggle('#wp-rail-paste', features.pasteFragment);
    toggle('#wp-import', features.importProject);
    toggle('#wp-save-json', features.exportProject);
    toggle('#wp-fingerprint', features.fingerprint);
    toggle('#wp-export', features.exportSite);
  }

  /**
   * 把运行模式同步到 DOM。API 层已经用 `mode.assertWritable()` 拦写，
   * 但用户看得见的界面也得跟着变：光标、禁用态、只读角标、悬浮工具条。
   * 具体的视觉规则在 editor.css 的 `[data-wp-mode]` 段，这里只负责挂状态。
   */
  private syncModeChrome(): void {
    const mode = this.mode.mode;
    const writable = this.mode.canWrite();
    applyModeChrome({ root: this.root, canvas: this.canvas }, mode);
    // 浮动工具条是「改这个节点」的入口，只读下直接收掉，别让用户点了没反应
    if (!writable) {
      this.floatBar?.remove();
      this.floatBar = null;
      this.hideFloatMenu();
    }
    this.events.emit('editor:mode', { mode, writable });
  }

  /**
   * 挂上协作接缝（`core/sync.ts`）；传 `null` 退回单机模式。
   * 只做出口/入口接线，**不做并发合并**，见 docs/arch/2026-12-08-collaboration.md。
   */
  attachSync(bridge: SyncBridge | null): void {
    this.syncBridge = bridge;
  }

  /**
   * 挂上 CRDT 协作通道（`collab/bridge.ts`）。与 `attachSync` 的区别见该文件的表：
   * 这条路上「两端同时改」能合并，不再是后到者覆盖。
   * 宿主只需把 `CrdtSync` 的 `apply` 指向 `applyRemoteProject`。
   */
  attachCrdt(sync: CrdtSync | null): void {
    this.conflictsOff?.();
    this.conflictsOff = null;
    this.crdt = sync;
    if (!sync) {
      this.paintCollab();
      return;
    }
    // 冲突是「有人在同一个锚点插了内容」的提示，不是错误：进面板等用户择一，
    // 不自动合并、不自动删——自动挑一边等于替用户决定内容。
    this.conflictsOff = sync.conflicts.subscribe(() => this.paintCollab());
    this.paintCollab();
  }

  /**
   * 挂上在线状态通道（`collab/presence.ts`）；传 `null` 关掉。
   *
   * presence 不走 CRDT 的原因写在那个文件里：它每秒都在变，进 lamport 时钟会污染
   * 撤销的冲突基线。所以它是一条独立的旁路，这里只负责「收到变了就重画」。
   */
  attachPresence(channel: PresenceChannel | null): void {
    this.presenceOff?.();
    this.presenceOff = null;
    this.presence = channel;
    if (!channel) {
      this.paintCollab();
      return;
    }
    const offChange = channel.subscribe(() => this.paintCollab());
    // 光标位置 = 选中节点。选中变化即上报，节流在通道里做（默认 120ms）
    const offSelect = this.Selection.onChange((nodeId) => channel.setState({ nodeId }));
    this.presenceOff = () => {
      offChange();
      offSelect();
    };
    channel.setState({ nodeId: this.selectedId });
    this.paintCollab();
  }

  /** 协作层的图省事入口：懒建 + 一次重画（渲染完、冲突变、有人上线都走这里） */
  private paintCollab(): void {
    const hasWork = this.crdt !== null || this.presence !== null;
    if (!hasWork) {
      this.collabLayer?.dispose();
      this.collabLayer = null;
      return;
    }
    this.collabLayer ??= createCollabLayer({
      canvas: () => this.canvas,
      portal: () => this.portal,
      t: (path, params) => this.t(path, params),
      conflicts: () => this.crdt?.conflicts.list() ?? [],
      resolveConflict: (id, keep) => this.crdt?.conflicts.resolve(id, keep) ?? null,
      dismissConflict: (id) => this.crdt?.conflicts.dismiss(id),
      peers: () => this.presence?.list() ?? [],
      removeNode: (id) => {
        this.Nodes.remove(id);
      },
      labelOf: (id) => this.collabLabel(id),
      selfId: () => this.crdt?.selfId ?? ''
    });
    this.collabLayer.paint();
  }

  /** 面板里的节点称呼：优先正文前 12 字，退化到标签名 */
  private collabLabel(id: string): string {
    const node = this.nodeOf(id);
    if (!node) return id.slice(-6);
    if (node.kind === 'text') return node.text.slice(0, 12) || node.kind;
    // 元素节点自己不带 text，正文在子节点里；只往下找第一段非空文本就够用了
    const stack: Node[] = [...(node.children ?? [])];
    while (stack.length) {
      const next = stack.shift()!;
      if (next.kind === 'text' && next.text.trim()) {
        const text = next.text.trim();
        return text.length > 12 ? `${text.slice(0, 12)}…` : text;
      }
      if (next.kind === 'element') stack.unshift(...(next.children ?? []));
    }
    return node.tag;
  }

  /**
   * 用合并后的工程整体替换（CRDT 通道的落地口）。
   *
   * 与导入用的 `applyProject` 有两处刻意不同：**不清撤销栈**（本地历史还成立），
   * 也**不动组件表之外的全局状态**——远端只改了内容，不该顺手重置主题或设备表。
   */
  applyRemoteProject(next: Project): void {
    const keepPageId = this.selectedPageId;
    const keepSelection = this.selectedId;
    this.project = next;
    if (!next.pages.some((page) => page.id === keepPageId)) {
      this.selectedPageId = next.pages[0]?.id ?? '';
    }
    const stillThere =
      keepSelection !== null && this.project.pages.some((page) => findNode(page.root, keepSelection) !== null);
    this.selectedId = stillThere ? keepSelection : null;
    this.renderRail();
    this.render();
    this.persist();
    this.Undo.notify();
  }

  /** 应用远端命令：不进撤销栈、不再往外发；供 `SyncBridge.apply` 调用 */
  applyRemoteCommand(command: Command, pageId?: string): void {
    this.commit(command.label ?? '远端改动', command.patches, false, {
      remote: true,
      pageId: pageId ?? this.page().id
    });
  }

  private reportError(error: Error, context: string): void {
    if (this.config.onError) this.config.onError(error, context);
    this.events.emit('editor:error', { context, error });
  }

  // ---------- 基础 ----------

  private page(): Page {
    return this.project.pages.find((page) => page.id === this.selectedPageId) ?? this.project.pages[0];
  }

  private nodeOf(id: string): Node | null {
    return findNode(this.page().root, id);
  }

  private pathOf(id: string): string[] | null {
    return pathOf(this.page().root, id);
  }

  // ---------- 公开 API 的宿主实现 ----------

  private renderHistoryButtons(): void {
    this.header.updateHistory();
  }

  /** 自定义设备落盘（内置档不写） */
  private persistCustomDevices(): void {
    this.project.customDevices = this.deviceTable
      .getAll()
      .filter((device) => !device.builtin)
      .map((device) => ({ ...device }));
    this.persist();
  }

  private setApiViewport(id: string): boolean {
    if (id !== 'auto' && !this.deviceTable.get(id)) return false;
    this.selectViewport(id);
    return true;
  }

  private insertApiNode(node: Node, parentId: string, slot: string | undefined, index: number | undefined): boolean {
    const parentPath = this.pathOf(parentId);
    if (!parentPath) return false;
    this.commit('插入节点', [{ op: 'insert', path: parentPath, slot, index, after: node }]);
    this.render();
    return true;
  }

  private removeApiNode(id: string): boolean {
    if (id === this.page().root.id || !this.nodeOf(id)) return false;
    this.removeNode(id);
    return true;
  }

  private moveApiNode(id: string, parentId: string, slot: string | undefined, index: number | undefined): boolean {
    const node = this.nodeOf(id);
    const location = this.locationOf(id);
    const targetPath = this.pathOf(parentId);
    if (!node || !location || !targetPath || id === parentId) return false;
    if (findNode(node, parentId)) return false; // 不能把节点拖进自己的子树
    this.commit('移动节点', [
      {
        op: 'move',
        path: targetPath,
        slot,
        fromSlot: location.slot,
        index,
        before: { parentId: location.parentId, index: location.index }
      }
    ]);
    this.render();
    return true;
  }

  /** 校验（JSON 字符串或工程对象），受限模式顺带挡住含 Tailwind 类的工程 */
  private validateApiProject(input: string | Project): ImportResult {
    const result = typeof input === 'string' ? importProject(input) : importProject(serializeProject(input));
    if (!result.ok) return result;
    if (this.runtimeMode === 'restricted' && hasTailwindClasses(result.project)) {
      return {
        ok: false,
        code: 'E-RESTRICTED',
        message: '受限模式不接受含 Tailwind 类的工程：导出不产出 utilities.css，页面会掉样式'
      };
    }
    return result;
  }

  /** 整体换工程（导入 / 插件 loadProjectData 共用），返回被展开的旧实例数 */
  private applyProject(next: Project): number {
    this.project = next;
    for (const device of next.customDevices ?? []) this.deviceTable.add(device);
    for (const page of this.project.pages) this.componentTable.recognize(page.root);
    for (const [categoryId, open] of Object.entries(this.project.libraryOpen ?? {})) {
      this.blockTable.setCategoryOpen(categoryId, open, { silent: true });
    }
    this.renderRail();
    this.selectedId = null;
    this.history.clear();
    const nameInput = this.root.querySelector<HTMLInputElement>('#wp-project-name');
    if (nameInput) nameInput.value = this.project.name;
    const migrated = this.expandLegacyInstances();
    this.persist();
    // 导入的工程可能带来新素材：字节在 IndexedDB 里，异步回填后再重画一次
    void this.Assets.hydrate();
    this.render();
    this.Undo.notify();
    return migrated;
  }

  private must<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) throw new Error(`missing ${selector}`);
    return el;
  }

  // ---------- 外壳 ----------

  private shell(): string {
    return `
    ${this.header.html()}

    <aside class="wp-rail">
      <nav class="wp-rail-tabs" id="wp-rail-tabs" role="tablist" aria-orientation="vertical" aria-label="${escapeAttr(
        this.t('rail.panelsAria')
      )}"></nav>
      <div class="wp-rail-main">
        <h2 class="wp-rail-title"><span id="wp-panel-title">${escapeHtml(this.t('rail.title'))}</span> <span class="wp-rail-hint" id="wp-frag-count"></span></h2>
        <input id="wp-search" class="wp-search" type="search" placeholder="${this.t('rail.searchPlaceholder')}" aria-label="${this.t('rail.search')}">
        <button class="wp-btn wp-btn--ghost wp-rail-add" type="button" id="wp-rail-paste">＋ ${this.t('rail.paste')}</button>
        <div id="wp-frag-list" class="wp-frag-list"></div>
      </div>
    </aside>

    <main class="wp-stage">
      ${layoutSplittersHtml(this.config.layout.resizable, (key) => this.t(key))}
      <div class="wp-stage-bar">
        <div class="wp-seg" id="wp-viewport-seg" role="group" aria-label="${escapeAttr(this.t('画布宽度'))}">
          ${this.viewportPresetsHtml()}
        </div>
        <span class="wp-stage-bar-spacer"></span>
        <span class="wp-chip" id="wp-canvas-meta">${this.t('节点数', { count: 0 })}</span>
        <span class="wp-chip" id="wp-class-meta">${this.t('类名数', { count: 0 })}</span>
        ${this.header.actionsHtml()}
      </div>
      <div class="wp-stage-scroll">
        <div class="wp-canvas-frame" id="wp-canvas-frame">
          <div class="wp-canvas wp-page" id="wp-canvas"></div>
        </div>
      </div>
    </main>

    <aside class="wp-inspector" id="wp-inspector"></aside>
    <input id="wp-file-json" type="file" accept=".json,application/json" hidden>
    <input id="wp-file-image" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden>
    <input id="wp-file-asset" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple hidden>`;
  }

  private bindChrome(): void {
    // 顶栏的绑定在 `HeaderView.mount()` 里（工程名 / 撤销重做 / 导入导出 / 指纹）
    mountLayoutResizers(this.root, this.config.layout, () => this.railCollapsed);
    // 片段 / 组件块：点击插入到根末尾；指针拖动作为补充
    this.must<HTMLElement>('#wp-frag-list').addEventListener('pointerdown', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-frag-del]')) return;
      const componentCard = target.closest<HTMLElement>('[data-component]');
      const card = componentCard ?? target.closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      event.preventDefault();
      const name = card.querySelector<HTMLElement>('.wp-frag-name, .wp-comp-name')?.textContent?.trim() || undefined;
      const glyph = card.querySelector<HTMLElement>('.wp-frag-thumb, .wp-comp-ico')?.innerHTML;
      if (componentCard) {
        this.drag.start(event, { kind: 'component', componentType: componentCard.dataset.component!, label: name, icon: glyph });
        return;
      }
      this.drag.start(event, { kind: 'fragment', fragmentId: card.dataset.fragment!, label: name, icon: glyph });
    });
    this.must<HTMLElement>('#wp-frag-list').addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const panelBtn = target.closest<HTMLElement>('[data-panel-btn]');
      if (panelBtn) {
        event.preventDefault();
        const [panelId, buttonId] = panelBtn.dataset.panelBtn!.split('::');
        this.runPanelButton(panelId, buttonId);
        return;
      }
      const toggle = target.closest<HTMLElement>('[data-cat-toggle]');
      if (toggle) {
        event.preventDefault();
        this.toggleLibraryCategory(toggle.dataset.catToggle!);
        return;
      }
      const del = target.closest<HTMLElement>('[data-frag-del]');
      if (del) {
        event.stopPropagation();
        this.deleteCustomFragment(del.dataset.fragDel!);
        return;
      }
      const assetDel = target.closest<HTMLElement>('[data-asset-del]');
      if (assetDel) {
        event.stopPropagation();
        this.removeAsset(assetDel.dataset.assetDel!);
        return;
      }
      if (target.closest('#wp-asset-upload')) {
        this.must<HTMLInputElement>('#wp-file-asset').click();
        return;
      }
      const assetTile = target.closest<HTMLElement>('[data-asset]');
      if (assetTile) {
        this.Assets.insert(assetTile.dataset.asset!);
        return;
      }
      const componentCard = target.closest<HTMLElement>('[data-component]');
      if (componentCard) {
        this.insertComponent(componentCard.dataset.component!, this.page().root.id, undefined);
        return;
      }
      const card = target.closest<HTMLElement>('[data-fragment]');
      if (!card) {
        if (target.closest('#wp-el-insert')) {
          const input = this.must<HTMLInputElement>('#wp-el-tag');
          this.insertElement(input.value, this.page().root.id, undefined);
          input.value = '';
          return;
        }
        const elButton = target.closest<HTMLElement>('[data-element]');
        if (elButton) this.insertElement(elButton.dataset.element!, this.page().root.id, undefined);
        return;
      }
      this.insertFragment(card.dataset.fragment!, this.page().root.id, undefined);
    });
    this.must<HTMLElement>('#wp-frag-list').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const asset = (event.target as HTMLElement).closest<HTMLElement>('[data-asset]');
      if (asset) {
        event.preventDefault();
        this.Assets.insert(asset.dataset.asset!);
        return;
      }
      const componentCard = (event.target as HTMLElement).closest<HTMLElement>('[data-component]');
      if (componentCard) {
        event.preventDefault();
        this.insertComponent(componentCard.dataset.component!, this.page().root.id, undefined);
        return;
      }
      const card = (event.target as HTMLElement).closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      event.preventDefault();
      this.insertFragment(card.dataset.fragment!, this.page().root.id, undefined);
    });

    this.must<HTMLButtonElement>('#wp-rail-paste').addEventListener('click', () => this.openPasteDialog());
    this.must<HTMLElement>('#wp-rail-tabs').addEventListener('click', (event) => {
      const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-panel-tab]');
      if (!tab) return;
      const id = tab.dataset.panelTab!;
      // 已展开时再点当前图标 = 收起内容区；收起状态下点任一图标 = 展开（切到该面板）
      if (!this.railCollapsed && this.panelTable.getActiveId() === id) {
        this.setRailCollapsed(true);
        return;
      }
      this.setActivePanel(id);
    });
    this.rail.bindTabKeys((id) => this.setActivePanel(id));
    this.must<HTMLInputElement>('#wp-search').addEventListener('input', (event) => {
      this.applyFragFilter((event.target as HTMLInputElement).value);
    });

    this.bindViewportButtons();

    this.canvas.addEventListener('click', (event) => {
      // 正在就地改字：点进来是挪光标，别把它重绘掉
      if ((event.target as HTMLElement).closest('[contenteditable="true"]')) return;
      // 明暗切换按钮：只切画布预览，不参与选中
      if ((event.target as HTMLElement).closest('.wp-theme-toggle')) {
        event.preventDefault();
        this.toggleCanvasScheme();
        return;
      }
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-wp-id]');
      // 画布里的链接 / 提交按钮只用于选中，不能真的导航或提交（否则编辑状态会丢）
      if ((event.target as HTMLElement).closest('a, button, input[type="submit"], label[for]')) {
        event.preventDefault();
      }
      const targetNode = target?.dataset.wpId ? this.nodeOf(target.dataset.wpId) : null;
      // 锁定图层不可选中（与 GrapesJS `locked` 一致），避免误拖误删
      if (targetNode && targetNode.kind === 'element' && targetNode.locked) {
        this.toast('该图层已锁定，先在右侧「图层」里解锁');
        return;
      }
      this.selectedId = target?.dataset.wpId ?? null;
      // 页面根不是可编辑元素：点画布空白应回到“页面设置”，而不是选中整页
      if (this.selectedId === this.page().root.id) this.selectedId = null;
      this.render();
    });

    // 画布内直接拖动（不必再按 Alt：那既不好发现，也会被 Windows 菜单抢走）
    // 生效范围（输入控件 / 可编辑区除外）与理由见 dnd/dragSource.ts
    this.offCanvasDrag = bindCanvasDragSource({
      canvas: this.canvas,
      nodeOf: (nodeId) => this.nodeOf(nodeId),
      canDrag: (node) => this.mode.canWrite() && this.componentTable.can(node, 'draggable'),
      onLocked: () => this.toast('该图层已锁定，先在右侧「图层」里解锁'),
      onSelect: (nodeId) => {
        this.selectedId = nodeId;
      },
      onStart: (event, nodeId) => this.drag.start(event, { kind: 'node', nodeId })
    });

    // 双击画布上的文字就地改：Enter / 失焦提交，Esc 放弃（见 ui/inlineText.ts）
    this.offInlineText = bindInlineText({
      canvas: this.canvas,
      resolve: (nodeId) => this.inlineTextTarget(nodeId),
      commit: (nodeId, textId, value) => this.commitTextNode(nodeId, textId, value),
      onEmpty: () => this.toast('文字不能留空，已还原')
    });

    const jsonInput = this.must<HTMLInputElement>('#wp-file-json');
    jsonInput.addEventListener('change', async () => {
      const file = jsonInput.files?.[0];
      jsonInput.value = '';
      if (!file) return;
      const raw = await file.text();
      const result = this.validateApiProject(raw);
      if (!result.ok) {
        if (result.code === 'E-RESTRICTED') {
          this.drawer(
            this.t('导入被拒绝'),
            [
              {
                title: 'restricted',
                body: this.t('受限模式不接受含 Tailwind 类的工程：这些类在导出时不产出 utilities.css，页面会掉样式。请换一个不含 Tailwind 类的工程，或在运行时恢复后重试。'),
                tone: 'error'
              }
            ]
          );
          return;
        }
        this.drawer('导入失败', [{ title: result.code, body: result.message, tone: 'error' }]);
        return;
      }
      const migrated = this.applyProject(result.project);
      this.toast(migrated > 0 ? this.t('工程已导入，{count} 个旧片段实例已展开为可编辑节点', { count: migrated }) : '工程已导入');
    });

    const imageInput = this.must<HTMLInputElement>('#wp-file-image');
    imageInput.addEventListener('change', async () => {
      const file = imageInput.files?.[0];
      imageInput.value = '';
      if (!file) return;
      try {
        const imported = file.type === 'image/svg+xml' ? importSvgFile(file) : await importBitmapFile(file);
        const target = this.imageReplaceTarget;
        this.imageReplaceTarget = null;
        const { asset } = await this.Assets.add(imported);
        if (target && this.nodeOf(target)?.kind === 'element') {
          this.replaceImageNode(target, asset.id);
          this.Modal.close();
          return;
        }
        this.insertAssetNode(asset.id);
        this.toast(this.t('图片已加入素材'));
      } catch (error) {
        this.drawer('图片导入失败', [{ title: String(error), body: '单图上限 20MB，位图统一转 webp。', tone: 'error' }]);
      }
    });

    const assetInput = this.must<HTMLInputElement>('#wp-file-asset');
    assetInput.addEventListener('change', async () => {
      const files = [...(assetInput.files ?? [])];
      assetInput.value = '';
      if (!files.length) return;
      let added = 0;
      let deduped = 0;
      for (const file of files) {
        try {
          const imported = file.type === 'image/svg+xml' ? importSvgFile(file) : await importBitmapFile(file);
          const result = await this.Assets.add(imported);
          if (result.deduped) deduped += 1;
          else added += 1;
        } catch (error) {
          this.toast(`「${file.name}」导入失败：${String(error)}`);
        }
      }
      if (added || deduped) {
        this.persist();
        this.renderRail();
        this.toast(
          deduped
            ? this.t('已加入素材库：新增 {count} 张，另有 {dup} 张与现有素材相同', { count: added, dup: deduped })
            : this.t('已加入素材库', { count: added })
        );
      }
    });

    // 素材库「从链接添加」：委托在 #wp-frag-list 上，面板重绘不用重绑
    bindAssetUrlIntake({ root: () => this.root, t: (key) => this.t(key), submit: (url) => this.addAssetFromUrl(url) });

    window.addEventListener('resize', () => this.refreshSpots('resize'));
    this.must<HTMLElement>('.wp-stage-scroll').addEventListener('scroll', () => this.refreshSpots('scroll'), { passive: true });

    window.addEventListener('keydown', (event) => {
      // 快捷键统一走注册表：插件可以注册、可以覆盖，输入框里的键不会被抢
      if (this.keymaps.handle(event, this, (id) => this.runCommand(id))) return;
      if (event.key === 'Escape') {
        this.hideFloatMenu();
      }
    });
  }

  // ---------- 持久化 ----------

  private async restore(): Promise<void> {
    const saved = await this.store.load();
    if (saved) {
      this.project = saved;
      // 组件类型识别：老工程 / 外部导入的节点按标记补 componentType 与默认属性
      for (const page of this.project.pages) this.componentTable.recognize(page.root);
      // 工程里存的自定义设备先注册，顶栏尺寸档与检查器才能跟上
      for (const device of saved.customDevices ?? []) this.deviceTable.add(device);
      // 片段库分类折叠状态：静默灌入，等 render() 统一重绘
      for (const [categoryId, open] of Object.entries(saved.libraryOpen ?? {})) {
        this.blockTable.setCategoryOpen(categoryId, open, { silent: true });
      }
      // 静默恢复不会触发重绘，这里补一次分类区刷新
      if (saved.libraryOpen) this.renderRail();
      this.must<HTMLInputElement>('#wp-project-name').value = saved.name;
      // 插件状态与工程一起回来：先全部 clear 再灌入，避免上一次会话的残留
      this.plugins.applyState(saved.plugins);
      const migrated = this.expandLegacyInstances();
      const repaired = this.repairNavPlaceholders();
      this.render();
      if (migrated > 0 || repaired > 0) {
        this.persist();
        this.toast(
          migrated > 0
            ? `已把 ${migrated} 个旧片段实例展开成可编辑节点`
            : '已修复导航占位（导航项仍由站点导航统一驱动）'
        );
      } else if (this.store.state.degraded) {
        this.toast('远端存档不可用，已载入本地兜底副本');
      } else {
        this.toast('已恢复上次编辑');
      }
    }
    this.setStatus(
      this.store.state.error || this.store.state.mode === 'memory' ? this.t('header.memoryOnly') : this.t('header.saved'),
      this.store.state.error || this.store.state.mode === 'memory' ? 'error' : undefined
    );
  }

  /**
   * 导航占位修复：早期展开实现会丢掉 `data-wp-nav` 属性，导致导航列表空掉。
   * 空 `<nav>` 一定是模板占位（导航项来自工程 nav，不在节点树里），按来源片段的变体补回。
   */
  private repairNavPlaceholders(): number {
    let count = 0;
    const variantOf = (fragmentId: string): string | null => {
      const fragment = getFragment(fragmentId);
      if (!fragment) return null;
      const match = /data-wp-nav="([a-z]+)"/.exec(fragment.templateHtml);
      return match ? match[1] : null;
    };
    const walk = (node: Node, inherited: string | null) => {
      if (node.kind === 'text') return;
      // sourceFragmentId 只标在展开根上，变体沿子树继承
      const want = (node.sourceFragmentId ? variantOf(node.sourceFragmentId) : null) ?? inherited;
      for (const child of node.children ?? []) {
        if (
          want &&
          child.kind === 'element' &&
          child.tag === 'nav' &&
          (child.children?.length ?? 0) === 0 &&
          !child.attrs['data-wp-nav']
        ) {
          child.attrs['data-wp-nav'] = want;
          count += 1;
        }
        walk(child, want);
      }
    };
    for (const page of this.project.pages) walk(page.root, null);
    return count;
  }

  /**
   * 旧数据迁移：历史工程里的"片段实例"内部元素不可点选，加载时原地展开成普通节点树。
   * 展开结果与实例渲染同源（同一份模板 + 已填参数 + 已放入 slot 的子节点），视觉不变。
   */
  private expandLegacyInstances(): number {
    let count = 0;
    const ctx: RenderContext = {
      mode: 'export',
      nav: this.project.nav,
      assets: this.project.assets,
      devices: this.deviceTable.getAll(),
      overrides: new Map()
    };
    const walk = (node: Node): Node => {
      if (node.kind === 'text') return node;
      const copy: ElementNode = { ...node };
      if (copy.children) copy.children = copy.children.map(walk);
      if (copy.slots) {
        copy.slots = Object.fromEntries(Object.entries(copy.slots).map(([name, list]) => [name, list.map(walk)]));
      }
      if (!copy.fragment) return copy;
      const fragment = getFragment(copy.fragment.id);
      if (!fragment) return copy;
      const slotsHtml: Record<string, string> = {};
      for (const [name, list] of Object.entries(copy.slots ?? {})) {
        slotsHtml[name] = list.map((child) => renderNode(child, ctx)).join('');
      }
      const expanded = expandFragment(
        {
          id: fragment.id,
          templateHtml: fragment.templateHtml,
          scopeClass: fragment.scopeClass,
          params: fragment.params
        },
        copy.props ?? {},
        slotsHtml,
        this.componentTable
      );
      if (!expanded) return copy;
      if (copy.anim) expanded.anim = copy.anim;
      count += 1;
      return expanded;
    };
    for (const page of this.project.pages) page.root = walk(page.root) as PageNode;
    return count;
  }

  /**
   * 把当前主题写进 `<style data-wp-base>`。
   * 画布与编辑器共用这份 CSS（层序见 styles/base.ts），所以只改文本、不碰 DOM。
   */
  private applyBaseCss(): void {
    const css = buildBaseCss(this.project.theme);
    if (css === this.baseText) return;
    this.baseText = css;
    injectBaseCss(document, css);
  }

  private persist(): void {
    this.project.updatedAt = new Date().toISOString();
    // 插件状态跟着工程走：每次落盘前现取一份，避免插件改了状态还要手动通知
    const pluginState = this.plugins.collectState();
    if (Object.keys(pluginState).length > 0) this.project.plugins = pluginState;
    else delete this.project.plugins;
    this.store.schedule(this.project);
    this.setStatus(this.t('header.editing'), 'dirty');
    window.setTimeout(() => {
      if (this.store.state.error) this.setStatus(this.t('header.saveFailed'), 'error');
      else if (this.store.state.degraded) this.setStatus(this.t('header.degraded'), 'dirty');
      else this.setStatus(this.t('header.saved'));
    }, 700);
  }

  // ---------- 提交 ----------

  /**
   * 内置副作用：落盘 → 重绘 → 广播 → 按钮态。
   *
   * 顺序写死在 `order` 上，谁想插队（提交后跑校验、打统计、自动快照）
   * 只要 `editor.effects.use({ id, order, run })`，不用改 `commit()`。
   */
  private registerBuiltinEffects(): void {
    this.effects.use({ id: 'persist', order: 10, run: () => this.persist() });
    this.effects.use({
      id: 'render',
      order: 20,
      run: (_editor, ctx) => {
        if (ctx.granularity === 'none') return;
        // 批量期间的排队由 `render` / `renderCanvas` 自己处理，这里只做粒度分派
        if (ctx.granularity === 'full') this.render();
        else this.renderCanvas();
      }
    });
    this.effects.use({
      id: 'broadcast',
      order: 30,
      run: (_editor, ctx) => this.changes.push({ label: ctx.label, pageId: ctx.pageId, patches: ctx.patchCount })
    });
    this.effects.use({
      id: 'undo-state',
      order: 40,
      run: () => {
        this.renderHistoryButtons();
        this.Undo.notify();
      }
    });
  }

  private runEffects(label: string, pageId: string, patchCount: number, granularity: Granularity, silent: boolean): void {
    this.effects.run(this, { label, pageId, patchCount, granularity, silent });
  }

  private commit(label: string, patches: Patch[], keepInspector = false, options: CommitOptions = {}): void {
    // 只读 / 预览模式：写入口在这里一刀切，界面与撤销栈都不动
    if (!this.mode.canWrite()) return;
    const pageId = options.pageId ?? this.page().id;
    // replace 的逆 patch 要靠 before 才能还原；调用方通常只给 after，这里统一补上当前快照
    const beforePage = this.project.pages.find((candidate) => candidate.id === pageId);
    const filled = patches.map((patch) => {
      if (patch.op !== 'replace' || patch.before || !beforePage) return patch;
      const node = resolvePath(beforePage.root, patch.path);
      return node ? { ...patch, before: node } : patch;
    });
    const command: Command = { id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label, patches: filled };
    const result = applyCommand(this.project, command, pageId);
    this.project = result.project;
    // 组件类型生命周期：插入 / 删除的子树逐节点广播（撤销重做同样走这里）
    this.notifyNodeLifecycle(pageId, filled);

    const silent = options.remote === true || options.silent === true || this.silentDepth > 0;
    if (!silent) {
      this.history.recordNodeCommand({
        pageId,
        command,
        inverse: result.inverse,
        mergeKey: options.mergeKey,
        withinMs: options.mergeWindowMs
      });
    }

    // 同步出口：远端回放的提交不再往外发（SyncBridge 也会拦，这里双保险）
    if (!options.remote) {
      this.syncBridge?.push(command, pageId);
      this.crdt?.pushCommand(command, pageId);
    }

    // 落盘 / 重绘 / 广播 / 撤销按钮：交给副作用管线，`keepInspector` 只表达「重绘到哪一层」
    this.runEffects(label, pageId, filled.length, keepInspector ? 'canvas' : 'full', silent);
  }

  /** 组件类型生命周期：把 insert / remove 补丁里的子树逐节点广播，并跑类型的 onInsert / onRemove */
  private notifyNodeLifecycle(pageId: string, patches: Patch[]): void {
    for (const patch of patches) {
      const snapshot = patch.op === 'insert' ? patch.after : patch.op === 'remove' ? patch.before : null;
      if (!snapshot || !('kind' in snapshot)) continue;
      const hook = patch.op === 'insert' ? 'insert' : 'remove';
      const visit = (node: Node) => {
        if (node.kind !== 'element') return;
        const componentType = this.componentTable.resolve(node)?.id ?? node.componentType ?? null;
        this.events.emit(hook === 'insert' ? 'editor:node-inserted' : 'editor:node-removed', {
          node,
          componentType,
          pageId
        });
        this.componentTable.runHook(node, hook, this);
        for (const child of node.children ?? []) visit(child);
        for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
      };
      visit(snapshot);
    }
  }

  /**
   * 静默执行一段程序化改动：里面的 `commit()` 不进撤销栈（迁移、批量导入、本地化都走这里）。   * 仍然落盘、仍然广播 change，所以插件看到的节点数是对的。
   */
  private withSilent<T>(fn: () => T): T {
    this.silentDepth += 1;
    try {
      return fn();
    } finally {
      this.silentDepth -= 1;
    }
  }

  /**
   * 批量改动：期间每次提交照常入栈、落盘、广播，但**不重绘**；
   * 结束时按最高粒度补一次。嵌套调用只在最外层收口。
   *
   * 撤销粒度不变——`batch` 合并的是渲染，不是历史：里面 10 次提交仍是 10 步可撤销。
   *
   * ```ts
   * editor.batch(() => {
   *   for (const block of blocks) editor.Component.add(block);
   * });
   * ```
   */
  batch<T>(fn: () => T): T {
    this.batchDepth += 1;
    try {
      return fn();
    } finally {
      this.batchDepth -= 1;
      if (this.batchDepth === 0) this.flushBatch();
    }
  }

  /** 收口一次排队的重绘：`full` 盖过 `canvas` */
  private flushBatch(): void {
    const granularity = this.batchPending;
    this.batchPending = null;
    if (!granularity || this.lifecycle.is('destroyed')) return;
    if (granularity === 'full') this.render();
    else this.renderCanvas();
  }

  /** 批量期间的粒度合并：全量一旦出现就保持全量 */
  private queueRender(granularity: Granularity): void {
    this.batchPending = this.batchPending === 'full' || granularity === 'full' ? 'full' : 'canvas';
  }

  /** 导航与页面级改动：整段快照入栈，撤销同样可逆 */
  private commitSnapshot(kind: 'nav' | 'pages', mutate: () => void, keepInspector = false): void {
    const silent = this.silentDepth > 0;
    if (kind === 'nav') {
      const before = structuredClone(this.project.nav);
      mutate();
      if (!silent) this.history.record({ kind: 'nav', before, after: structuredClone(this.project.nav) });
    } else {
      const before = structuredClone(this.project.pages);
      mutate();
      if (!this.project.pages.some((page) => page.id === this.selectedPageId)) {
        this.selectedPageId = this.project.pages[0].id;
      }
      if (!silent) this.history.record({ kind: 'pages', before, after: structuredClone(this.project.pages) });
    }
    this.runEffects(
      `保存${kind === 'nav' ? '导航' : '页面'}`,
      this.selectedPageId,
      0,
      keepInspector ? 'canvas' : 'full',
      silent
    );
  }

  /**
   * 主题改动：只换 `<style data-wp-base>` 的文本。
   * 节点树一个字节没动 → 画布 DOM 不用重建，检查器的输入框也不会失焦；
   * 变量更新后画布、覆盖类、片段样式立即跟着变，是真正的所见即所得。
   */
  private commitTheme(mutate: (theme: SiteTheme) => SiteTheme): void {
    const before = normalizeTheme(this.project.theme);
    this.project.theme = mutate(structuredClone(before));
    const after = this.project.theme;
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const silent = this.silentDepth > 0;
    if (!silent) this.history.record({ kind: 'theme', before, after: structuredClone(after) });
    this.applyBaseCss();
    this.applyCanvasScheme();
    // 节点树没动 → 只要落盘 / 广播 / 按钮态，重绘一层都不做（granularity: 'none'）
    this.runEffects('修改站点主题', this.selectedPageId, 0, 'none', silent);
  }

  private undo(): void {
    if (!this.mode.canWrite()) return;
    const entry = this.history.undo();
    if (!entry) return;
    this.applyHistory(entry, 'undo');
    this.announceHistory(entry, 'undo');
    // 撤销也广播一次 change：插件不必自己监听 render 才能跟上节点数
    this.runEffects('撤销', this.selectedPageId, 0, 'full', false);
  }

  private redo(): void {
    if (!this.mode.canWrite()) return;
    const entry = this.history.redo();
    if (!entry) return;
    this.applyHistory(entry, 'redo');
    this.announceHistory(entry, 'redo');
    this.runEffects('重做', this.selectedPageId, 0, 'full', false);
  }

  /**
   * 协作下把撤销 / 重做也广播出去，并把「有几条因为别人已改而跳过」告诉用户。
   * 本地已经改了，所以这里只补内核那一半；没有接协作时是个空操作。
   */
  private announceHistory(entry: HistoryEntry, direction: 'undo' | 'redo'): void {
    const result = this.crdt?.broadcastHistoryEntry(entry, direction);
    if (!result || result.skipped === 0) return;
    const key = direction === 'undo' ? '已撤销，{count} 处因他人已修改而跳过' : '已重做，{count} 处因他人已修改而跳过';
    this.toast(this.t(key, { count: result.skipped }));
  }

  /** 一键清空当前页面的全部内容（保留页面本身，可撤销） */
  private clearPage(): void {
    const root = this.page().root;
    const kids = root.children ?? [];
    if (!kids.length) {
      this.toast(this.t('页面已经是空的'));
      return;
    }
    const patches: Patch[] = kids.map((child, index) => ({
      op: 'remove',
      path: [root.id, child.id],
      before: child,
      index
    }));
    this.commit(this.t('清空页面内容'), patches);
    this.selectedId = null;
    this.render();
    this.toast(this.t('已清空页面内容，可撤销恢复'));
  }

  private applyHistory(entry: HistoryEntry, direction: 'undo' | 'redo'): void {
    this.project = applyHistoryEntry(this.project, entry, direction);
    if (entry.kind === 'pages' && !this.project.pages.some((page) => page.id === this.selectedPageId)) {
      this.selectedPageId = this.project.pages[0].id;
      this.selectedId = null;
    }
  }

  // ---------- 操作 ----------

  private insertFragment(fragmentId: string, containerId: string, slot: string | undefined, index?: number): void {
    const fragment = getFragment(fragmentId);
    if (!fragment) return;
    const props: Record<string, PropValue> = {};
    for (const spec of fragment.params) {
      if (spec.default !== undefined) props[spec.key] = spec.default;
      else if (spec.type === 'boolean') props[spec.key] = false;
      else if (spec.type === 'number') props[spec.key] = spec.min ?? 1;
      else props[spec.key] = '';
    }

    // 万物皆节点：组件插入即展开成普通节点树，之后每个元素都能单独选中、拖拽、改属性
    const node = expandFragment(
      {
        id: fragment.id,
        templateHtml: fragment.templateHtml,
        scopeClass: fragment.scopeClass,
        params: fragment.params
      },
      props,
      {},
      this.componentTable
    );
    if (!node) return;
    // 粘贴来的片段当时剥离过脚本 / 按钮：给展开后的根节点留标记，选中时提示
    if (fragment.lostInteraction) node.deinteracted = { ...fragment.lostInteraction };

    const parentPath = this.pathOf(containerId);
    if (!parentPath) return;
    this.commit(this.t('插入 {name}', { name: fragment.name }), [
      { op: 'insert', path: parentPath, slot, index, after: node }
    ]);
    this.selectedId = node.id;
    this.render();
  }

  /** 插入一个已注册的 Component 块（模板直接展开成普通节点） */
  private insertComponent(typeId: string, containerId: string, index?: number): void {
    const type = this.componentTable.get(typeId);
    const node = createComponentInstance(typeId, this.componentTable);
    const parentPath = this.pathOf(containerId);
    if (!type || !node || !parentPath) return;
    this.commit(this.t('插入 {name}', { name: type.block?.label ?? type.label ?? typeId }), [{ op: 'insert', path: parentPath, index, after: node }]);
    this.selectedId = node.id;
    this.render();
  }
  /** 插入一个空元素节点（任意标签名），这是"任意元素皆可为节点"的入口 */
  private insertElement(tag: string, containerId: string, slot: string | undefined, index?: number): void {
    const name = tag.trim().toLowerCase();
    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
      this.toast('标签名不合法');
      return;
    }
    const defaults: Record<string, Partial<ElementNode>> = {
      div: { classList: [], children: [] },
      section: { children: [] },
      p: { children: [] },
      h1: { children: [] },
      h2: { children: [] },
      h3: { children: [] },
      a: { attrs: { href: '#' }, children: [] },
      img: { attrs: { src: '', alt: '' } },
      button: { attrs: { type: 'button' }, children: [] },
      input: { attrs: { type: 'text' } },
      textarea: { attrs: { rows: '4' } },
      ul: { children: [] },
      li: { children: [] },
      span: { children: [] }
    };
    const init = defaults[name] ?? { children: [] };
    const node = createElementNode(name, init);
    const parentPath = this.pathOf(containerId);
    if (!parentPath) return;
    this.commit(this.t('插入 <{name}>', { name }), [{ op: 'insert', path: parentPath, slot, index, after: node }]);
    this.selectedId = node.id;
    this.render();
  }

  /**
   * 开始一次「外部内容拖进画布」（插件扩展点）：落点算法、插入线、Esc / 失焦取消都复用画布那一套，
   * 插件（例如图标面板）只需在 `onDrop(spot)` 里往模型写内容，不必自己造一套拖拽。
   */
  startDrag(event: PointerEvent, payload: DragPayload): void {
    if (!this.mode.canWrite()) return;
    this.drag.start(event, payload);
  }

  private drop(payload: DragPayload, target: { parentPath: string[]; index: number; slot?: string }): void {
    // slot 落点的 parentPath 末尾是 `slot:xxx` 标记，容器是它前面那个节点
    const containerId = target.parentPath.filter((segment) => !segment.startsWith('slot:')).at(-1);
    if (!containerId) return;
    if (payload.kind === 'custom') {
      payload.onDrop?.({ parentId: containerId, index: target.index, slot: target.slot });
      return;
    }
    if (payload.kind === 'component' && payload.componentType) {
      this.insertComponent(payload.componentType, containerId, target.index);
      return;
    }
    if (payload.kind === 'fragment' && payload.fragmentId) {
      this.insertFragment(payload.fragmentId, containerId, target.slot, target.index);
      return;
    }
    if (payload.kind === 'node' && payload.nodeId && payload.nodeId !== containerId) {
      const location = this.locationOf(payload.nodeId);
      if (!location) return;
      // 不能把节点拖进自己的子树（视图层已经拦了，这里再兜一次：模型错了视图也救不回来）
      if (target.parentPath.includes(payload.nodeId)) return;
      const sameParent = location.parentId === containerId && location.slot === target.slot;
      // 落回原位（原位之前 / 原位之后）不产生一条空提交
      if (sameParent && (target.index === location.index || target.index === location.index + 1)) return;
      // target.index 是「插到第 N 个兄弟之前」；patch 记的是元素就位后的真实下标，
      // 同一列表里往下移时元素已经被摘走，所以要减 1（否则 [A,B,C] 拖 A 会落成 [B,C,A]）。
      const afterIndex = sameParent && target.index > location.index ? target.index - 1 : target.index;
      this.commit('移动节点', [
        {
          op: 'move',
          path: target.parentPath,
          slot: target.slot,
          fromSlot: location.slot,
          before: { parentId: location.parentId, index: location.index },
          after: { parentId: containerId, index: afterIndex }
        }
      ]);
    }
  }

  /** 节点在父级中的位置：父节点 id + 插槽名 + 下标 */
  private locationOf(nodeId: string): { parentId: string; slot?: string; index: number } | null {
    return locateNode(this.page().root, nodeId);
  }

  private removeNode(nodeId: string): void {
    if (nodeId === this.page().root.id) return;
    const path = this.pathOf(nodeId);
    const location = this.locationOf(nodeId);
    const node = this.nodeOf(nodeId);
    if (!path || !location || !node) return;
    if (!this.componentTable.can(node, 'removable')) {
      this.toast('这个组件类型不允许删除');
      return;
    }
    this.commit('删除节点', [{ op: 'remove', path, slot: location.slot, index: location.index, before: structuredClone(node) }]);
    this.selectedId = null;
    this.render();
  }

  private updateNode(
    nodeId: string,
    mutate: (node: ElementNode) => void,
    keepInspector = false,
    options: CommitOptions = {}
  ): void {
    const node = this.nodeOf(nodeId);
    if (!node || node.kind !== 'element') return;
    const clone = structuredClone(node);
    mutate(clone);
    const path = this.pathOf(nodeId);
    if (!path) return;
    this.commit('编辑节点', [{ op: 'replace', path, after: clone }], keepInspector, options);
  }

  /** 素材库「从链接添加」：只存地址，不下载字节（图床 / OSS 场景） */
  private async addAssetFromUrl(url: string): Promise<void> {
    const { asset, deduped } = await this.Assets.addUrl(url);
    if (deduped) {
      this.toast(this.t('这个链接已在素材库'));
      return;
    }
    this.insertAssetNode(asset.id);
    this.toast(this.t('链接素材已加入'));
  }

  /** 单张图片的 object URL（缓存；没有字节时退回外链地址） */
  private assetSrcById(id: string): string {
    const asset = this.project.assets[id];
    if (!asset) return '';
    const cached = this.assetUrls.get(id);
    if (cached) return cached;
    const bytes = this.assetBytes.get(id);
    if (!bytes || !bytes.byteLength) return asset.sourceUrl ?? '';
    const url = URL.createObjectURL(new Blob([toArrayBuffer(bytes)], { type: asset.mime }));
    this.assetUrls.set(id, url);
    return url;
  }

  private dropAssetBytes(id: string): void {
    this.assetBytes.delete(id);
    const url = this.assetUrls.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      this.assetUrls.delete(id);
    }
  }

  private assetUsage(id: string) {
    return collectAssetUsage(this.project.pages, id);
  }

  /** 把已入库的素材插成 `<img>` 节点；选中图片节点时改为替换这张图 */
  private insertAssetNode(id: string): boolean {
    const asset = this.project.assets[id];
    if (!asset) return false;
    const selected = this.selectedId ? this.nodeOf(this.selectedId) : null;
    if (selected?.kind === 'element' && selected.tag === 'img') {
      return this.replaceImageNode(selected.id, id);
    }
    const parent = this.selectedId && this.nodeOf(this.selectedId)?.kind === 'element' ? this.selectedId : this.page().root.id;
    const image = createElementNode('img', {
      attrs: { src: '', alt: asset.alt },
      classList: ['w-full', 'object-cover'],
      assetId: asset.id,
      children: []
    });
    const path = this.pathOf(parent);
    if (!path) return false;
    this.commit('插入图片', [{ op: 'insert', path, after: image }]);
    this.selectedId = image.id;
    this.render();
    return true;
  }

  /** 选中图片块（figure）时也允许更换：子树里恰好只有一张图就锁定它 */
  private resolveImageTarget(nodeId: string): string | null {
    return resolveImageTarget(this.nodeOf(nodeId));
  }

  /** 把素材换到已有 `<img>` 上：保留类名 / 布局，只改 assetId 与 alt */
  private replaceImageNode(nodeId: string, assetId: string): boolean {
    const asset = this.project.assets[assetId];
    const node = this.nodeOf(nodeId);
    if (!asset || !node || node.kind !== 'element' || node.tag !== 'img') return false;
    this.updateNode(nodeId, (clone) => {
      clone.assetId = assetId;
      clone.attrs = { ...clone.attrs, src: '', alt: asset.alt };
    });
    this.toast(this.t('已更换图片'));
    return true;
  }

  /** 图片改走手填链接：清掉 `assetId`，`src` 落 `attrs.src`；alt 优先用输入值，其次沿用素材的 */
  private setImageSrc(nodeId: string, rawSrc: string, alt: string): void {
    const node = this.nodeOf(nodeId);
    if (!node || node.kind !== 'element' || node.tag !== 'img') return;
    const src = rawSrc.trim();
    if (!src) return;
    const asset = node.assetId ? this.project.assets[node.assetId] : null;
    this.updateNode(nodeId, (clone) => {
      delete clone.assetId;
      clone.attrs = { ...clone.attrs, src, alt: alt || asset?.alt || clone.attrs.alt || '' };
    });
    this.toast(this.t('已改用外链图片'));
  }

  /** 图片节点专用：更换图片（从素材库挑一张，或上传新图） */
  private openImageReplaceDialog(nodeId: string): void {
    const targetId = this.resolveImageTarget(nodeId);
    const target = targetId ? this.nodeOf(targetId) : null;
    if (!targetId || !target || target.kind !== 'element' || target.tag !== 'img') return;
    this.imageReplaceTarget = targetId;
    this.hideFloatMenu();
    const assets = this.Assets.list();
    const body = this.Modal.open({
      title: this.t('更换图片'),
      content: imagePickerHtml({ t: (key) => this.t(key), assets, srcOf: (id) => this.assetSrcById(id) }),
      actions: [
        {
          label: this.t('打开素材库'),
          tone: 'ghost',
          onClick: () => {
            this.setActivePanel('assets');
          }
        }
      ]
    });
    body.querySelector<HTMLElement>('#wp-img-pick-upload')?.addEventListener('click', () => {
      this.must<HTMLInputElement>('#wp-file-image').click();
    });
    for (const tile of body.querySelectorAll<HTMLElement>('[data-pick-asset]')) {
      tile.addEventListener('click', () => {
        const id = tile.dataset.pickAsset!;
        this.imageReplaceTarget = null;
        this.replaceImageNode(targetId, id);
        this.Modal.close();
      });
    }
  }

  // ---------- 渲染 ----------

  private render(): void {
    if (this.lifecycle.is('destroyed')) return;
    if (this.batchDepth > 0) {
      this.queueRender('full');
      return;
    }
    const previous = this.emittedSelection;
    this.renderCanvas();
    this.renderInspector();
    if (previous !== this.selectedId) {
      this.emittedSelection = this.selectedId;
      const node = this.selectedId ? this.nodeOf(this.selectedId) : null;
      this.events.emit('editor:select', {
        id: this.selectedId,
        previous,
        tag: node && node.kind === 'element' ? node.tag : null
      });
    }
    this.events.emit('editor:render', { pageId: this.selectedPageId, selectedId: this.selectedId });
    this.Selection.notifyIfChanged();
    // 左栏页面 / 图层树跟画布是同一份状态：结构或选中变化后同步高亮与树形
    if (this.panelTable.getActivePanel()?.id === 'pages') this.renderRail();
  }

  /**
   * 预览档 → 画布断点标记。
   * 编辑器不能用媒体查询表达断点隐藏（媒体查询跟浏览器窗口走，不跟画布宽度走），
   * 所以把当前档写到画布上，由 editor.css 的 `[data-wp-bp] [data-wp-hidden~=档]` 规则生效。
   * 自适应档不抑制任何内容：设计态要能看到全部节点。
   */
  /**
   * 画布档位 → `data-wp-bp`：档位来自设备管理器，不再靠宽度反查写死的映射表。
   * 只有「带媒体条件」的设备才落档位标记；`auto` / 无媒体条件的设备 = 自适应档。
   */
  private applyViewportBreakpoint(): void {
    this.canvasView.applyBreakpoint();
  }

  /** 顶栏尺寸分段控件：自适应 + 设备管理器里的每一档（宽度 / 高度 / 图标都来自设备） */
  private viewportPresetsHtml(): string {
    return viewportPresets(this.deviceTable.getAll())
      .map((preset) => {
        const label = preset.label.trim();
        const icon = preset.icon?.trim() ?? '';
        const size = preset.width > 0 ? (preset.height ? `${preset.width}×${preset.height}` : `${preset.width}px`) : '';
        const hint = [label, size].filter(Boolean).join(' · ') || preset.id;
        const cls = icon ? 'wp-seg-icon' : '';
        const pressed = preset.id === this.viewportId;
        return `<button type="button" data-viewport="${escapeAttr(preset.id)}" class="${cls}" title="${escapeAttr(hint)}" aria-label="${escapeAttr(hint)}" aria-pressed="${pressed}">${icon || escapeHtml(label || preset.id)}</button>`;
      })
      .join('');
  }

  /** 绑定尺寸按钮（顶栏重建后要重新绑） */
  private bindViewportButtons(): void {
    this.root.querySelectorAll<HTMLElement>('[data-viewport]').forEach((button) => {
      button.addEventListener('click', () => this.selectViewport(button.dataset.viewport ?? 'auto'));
    });
  }

  /** 切画布尺寸：尺寸来设备表，`data-wp-bp` 跟设备 id；高度有值就固定，否则跟内容 */
  private selectViewport(id: string): void {
    const preset = viewportPresets(this.deviceTable.getAll()).find((item) => item.id === id) ?? viewportPresets(this.deviceTable.getAll())[0];
    this.viewportId = preset.id;
    this.viewport = preset.width;
    for (const sibling of this.root.querySelectorAll<HTMLElement>('[data-viewport]')) {
      sibling.setAttribute('aria-pressed', String(sibling.dataset.viewport === preset.id));
    }
    this.applyViewportSize();
    this.applyViewportBreakpoint();
  }

  /** 把当前档位的宽 / 高落到画布框上（`0` = 自适应 / 跟随内容） */
  private applyViewportSize(): void {
    this.canvasView.applyFrameSize();
  }

  /** 设备表变了（注册 / 删除 / 改宽高）：顶栏分段控件重绘，当前档位按 id 保留 */
  private refreshViewportPresets(): void {
    const seg = this.root.querySelector<HTMLElement>('#wp-viewport-seg');
    if (seg) {
      const keep = this.viewportId;
      seg.innerHTML = this.viewportPresetsHtml();
      this.bindViewportButtons();
      this.selectViewport(viewportPresets(this.deviceTable.getAll()).some((item) => item.id === keep) ? keep : 'auto');
    }
    this.renderInspector();
  }

  /**
   * 画布色彩模式预览：直接改 `#wp-canvas` 上的 `.dark` / `.light` 类。
   *
   * 这就是导出站点的同一套约定（Tailwind class 策略）：`.dark` 一挂，
   * 主题变量块与 `dark:` 工具类同时翻。三种固定模式强制给类、`auto` 时按系统偏好给类，
   * 所以编辑者的系统深浅不会污染站点设定。
   */
  private applyCanvasScheme(): void {
    this.canvasView.applyScheme();
  }

  /** 画布上点切换按钮：只改预览，不动工程主题，也不入撤销栈 */
  private toggleCanvasScheme(): void {
    this.previewDark = !this.previewDark;
    this.applyCanvasScheme();
    this.toast(this.previewDark ? '画布预览：深色' : '画布预览：浅色');
  }

  /** 当前页面上所有明暗切换按钮的节点 id */
  private themeToggleIds(): string[] {
    const found: string[] = [];
    const walk = (node: Node): void => {
      if (node.kind !== 'element') return;
      if (node.classList.includes(THEME_TOGGLE_CLASS)) found.push(node.id);
      node.children?.forEach(walk);
      for (const list of Object.values(node.slots ?? {})) list.forEach(walk);
    };
    walk(this.page().root);
    return found;
  }

  /** 当前页第一个指定标签的节点（用来把切换按钮塞进 header） */
  private firstTagNode(node: Node, tag: string): ElementNode | null {
    if (node.kind !== 'element') return null;
    if (node.tag === tag) return node;
    for (const child of node.children ?? []) {
      const hit = this.firstTagNode(child, tag);
      if (hit) return hit;
    }
    for (const list of Object.values(node.slots ?? {})) {
      for (const child of list) {
        const hit = this.firstTagNode(child, tag);
        if (hit) return hit;
      }
    }
    return null;
  }

  /** 把「明暗切换」按钮插进页面：优先 header 的横向内容行末尾，没有 header 就插到页面顶部 */
  private placeThemeToggle(): void {
    const page = this.page();
    const header = this.firstTagNode(page.root, 'header');
    // header 的直接子节点通常只有一个 flex 行，按钮要落在那一行里，别另起一行
    const inner = header?.children?.find((child): child is ElementNode => child.kind === 'element');
    const container: ElementNode = inner ?? header ?? page.root;
    if (!container.children) {
      this.toast('这个容器还没展开，换个位置试试');
      return;
    }
    const before = this.themeToggleIds().length;
    this.insertFragment('theme-toggle', container.id, undefined, container.children.length);
    if (this.themeToggleIds().length > before) {
      this.toast(header ? '切换按钮已放进 header 行内' : '页面没有 header，按钮已插到顶部');
    }
  }

  /** 只重绘画布与页面标签，保留检查器 DOM（导航编辑时避免输入框失焦） */
  /** 当前运行时模式：`restricted` 时意图全落覆盖类、导出不产出 utilities.css */
  getRuntimeMode(): RuntimeMode {
    return this.runtimeMode;
  }

  // ---------- 受限模式（§6.3） ----------

  /** 启动探针：`runtimeProbe: 'auto'` 才实测，失败即降级；`off` 恒为 normal */
  private async detectRuntime(): Promise<void> {
    if (this.config.runtimeProbe !== 'auto') {
      this.applyRuntimeMode('normal');
      return;
    }
    // 探针用的 `p-4` 先让运行时生成出来：运行时只按画布现有类名增量产 CSS，
    // 空工程 / 不含 p-4 的工程里这条规则本来就不存在，不 prepare 会稳定误判受限。
    const available = await probeTailwindRuntime(this.canvas, {
      prepare: () => this.runtime.ensure(['p-4'])
    });
    if (this.lifecycle.is('destroyed')) return;
    // 探针往 style 里塞了类，测完按当前画布重算一次，别把探测痕迹留在产物里
    this.renderCanvas();
    this.applyRuntimeMode(available ? 'normal' : 'restricted');
  }

  /** 切运行时模式：重绘画布（意图落点变了）、顶栏提示条、粘贴/导入闸门一起跟上 */
  applyRuntimeMode(mode: RuntimeMode): void {
    const changed = this.runtimeMode !== mode;
    this.runtimeMode = mode;
    this.root.dataset.runtime = mode;
    this.paintRuntimeBanner();
    this.applyRuntimeGates();
    if (changed) {
      this.renderCanvas();
      this.renderInspector();
      this.events.emit('editor:runtime-mode', mode);
    }
  }

  /** 顶栏提示条：受限时常驻，说明降级原因与后果 */
  private paintRuntimeBanner(): void {
    let banner = this.root.querySelector<HTMLElement>('#wp-runtime-banner');
    if (this.runtimeMode !== 'restricted') {
      banner?.remove();
      return;
    }
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'wp-runtime-banner';
      banner.className = 'wp-runtime-banner';
      banner.setAttribute('role', 'status');
      this.root.append(banner);
    }
    banner.innerHTML = `<strong>${this.t('受限模式')}</strong><span>${escapeHtml(
      this.t('Tailwind 运行时未生效：间距 / 对齐 / 圆角等意图改为写覆盖类，粘贴建片段与含 Tailwind 类工程的导入已禁用；导出不产出 utilities.css，报告记 runtimeMode=restricted。')
    )}</span>`;
  }

  /** 受限闸门：粘贴入口禁用，类名 token 面板只读，导出走确认弹窗 */
  private applyRuntimeGates(): void {
    const restricted = this.runtimeMode === 'restricted';
    for (const id of ['#wp-paste', '#wp-rail-paste']) {
      const button = this.root.querySelector<HTMLButtonElement>(id);
      if (!button) continue;
      // 先记下模板里写好的提示，退出受限模式时还原；不能直接赋空串，否则 title 被抹掉
      button.dataset.gateTitle ??= button.title;
      button.disabled = restricted;
      button.title = restricted ? this.t('受限模式下不可用：Tailwind 运行时未生效') : button.dataset.gateTitle;
    }
  }

  /**
   * 画布重绘。DOM 侧全在 `CanvasView`，这里只负责把"页面节点树"翻译成
   * 渲染上下文与统计数字——谁懂 `renderNode`、谁懂 Tailwind 运行时，谁去算。
   */
  private renderCanvas(): void {
    if (this.lifecycle.is('destroyed')) return;
    if (this.batchDepth > 0) {
      this.queueRender('canvas');
      return;
    }
    this.applyBaseCss();
    this.canvasView.render();
    // 协作装饰必须在渲染之后：类名挂在刚生成的 DOM 上，先画就被 innerHTML 冲掉了
    this.collabLayer?.paint();
  }

  private canvasPayload(): CanvasPayload {
    const page = this.page();
    const overrides = new Map<string, string[]>();
    const ctx: RenderContext = {
      mode: 'editor',
      nav: this.project.nav,
      assets: this.project.assets,
      devices: this.deviceTable.getAll(),
      resolveAssetSrc: (asset) => this.assetSrcById(asset.id),
      overrides,
      restricted: this.runtimeMode === 'restricted',
      ruleDecls: nodeRuleDeclMap(page.styles, this.project.globalStyles)
    };
    return {
      html: page.root.children?.length ? renderNode(page.root, ctx) : '',
      classNames: this.runtimeMode === 'restricted' ? [] : collectClassNames(page.root),
      overrideCss: buildOverrideCss(overrides, undefined, this.deviceTable.getAll()),
      pageCss: genericRulesCss(page.styles),
      stats: {
        nodes: countTreeNodes(page.root),
        classTotal: this.runtime.size,
        classActive: this.runtime.resolved,
        unresolved: this.runtime.unresolved()
      }
    };
  }

  // ---------- 画布悬浮工具条（GrapesJS 式选中工具条） ----------

  /** 内置 Spot：选中工具条。插件可注册自己的（间距手柄、拖放指示线…） */
  private registerBuiltinSpots(): void {
    this.spots.register('float-bar', {
      id: 'float-bar',
      visible: () => Boolean(this.selectedId),
      update: () => this.positionFloatBar(),
      hide: () => {
        if (this.floatBar) this.floatBar.hidden = true;
        this.hideFloatMenu();
      }
    });
  }

  /** 让叠加层按 reason 重排（同帧多次调用只排一次） */
  private refreshSpots(reason: SpotReason): void {
    this.spots.refresh(this, reason);
  }

  private ensureFloatBar(): HTMLElement {
    if (this.floatBar) return this.floatBar;
    const bar = document.createElement('div');
    bar.className = 'wp-float-bar';
    bar.hidden = true;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '节点操作');
    bar.innerHTML = this.floatBarHtml();

    bar.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-float-action]');
      if (!btn || !this.selectedId) return;
      const action = btn.dataset.floatAction;
      if (action === 'more') {
        this.toggleFloatMenu(btn);
        return;
      }
      this.runNodeAction(action!, this.selectedId);
    });

    // 拖动按钮：从工具条直接启动画布内移动（和直接在画布上拖一样），拖动期间工具条让出命中。
    // 用委托而不是逐个绑定，插槽重绘后依然有效。
    bar.addEventListener('pointerdown', (event) => {
      const move = (event.target as HTMLElement).closest<HTMLElement>('[data-float-action="move"]');
      if (!move || !this.selectedId) return;
      const node = this.nodeOf(this.selectedId);
      if (!this.componentTable.can(node, 'draggable')) {
        this.toast('这个组件类型不允许拖动');
        return;
      }
      event.preventDefault();
      this.drag.start(event, { kind: 'node', nodeId: this.selectedId });
    });

    this.portal.append(bar);
    this.floatBar = bar;
    this.mountSlot('float-bar', bar);

    // 点工具条与菜单以外的任何地方收掉菜单
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.floatMenu) return;
        const target = event.target as HTMLElement;
        if (this.floatMenu.contains(target) || target.closest('[data-float-action="more"]')) return;
        this.hideFloatMenu();
      },
      true
    );

    return bar;
  }

  /** 工具条 HTML：内置五个动作 + 插件插槽按钮 */
  private floatBarHtml(): string {
    return `
      <button type="button" data-float-action="up" title="${escapeAttr(this.t('上移一层'))}">${ICON.arrowUp}</button>
      <button type="button" data-float-action="down" title="${escapeAttr(this.t('下移一层'))}">${ICON.arrowDown}</button>
      <button type="button" data-float-action="move" title="${escapeAttr(this.t('拖动调整位置'))}">${ICON.move}</button>
      <button type="button" data-float-action="duplicate" title="${escapeAttr(this.t('复制节点'))}">${ICON.duplicate}</button>
      <button type="button" data-float-action="select-parent" title="${escapeAttr(this.t('选中父级'))}">${ICON.parent}</button>
      <button type="button" data-float-action="delete" title="${escapeAttr(this.t('删除节点'))}" class="wp-float-danger">${ICON.close}</button>
      <button type="button" data-float-action="more" title="${escapeAttr(this.t('更多操作'))}">${ICON.more}</button>
      ${this.slots.html('float-bar', this.slotContext('float-bar'))}
    `;
  }

  private rebuildFloatBar(): void {
    if (!this.floatBar) return;
    this.unmountSlot('float-bar');
    this.floatBar.innerHTML = this.floatBarHtml();
    this.mountSlot('float-bar', this.floatBar);
    this.refreshSpots('update');
  }

  /** 菜单 HTML：内置动作 + 插件插槽项；图片相关只对 `<img>` 节点开放 */
  private floatMenuHtml(): string {
    const imageTarget = this.selectedId ? this.resolveImageTarget(this.selectedId) : null;
    return `
      ${imageTarget ? `<button type="button" data-menu-action="replace-image">${this.t('更换图片')}</button>` : ''}
      ${this.config.features.saveFragment ? `<button type="button" data-menu-action="save-fragment">${this.t('另存为片段')}</button>` : ''}
      <button type="button" data-menu-action="delete" class="wp-float-danger">${this.t('删除节点')}</button>
      ${this.slots.html('float-menu', this.slotContext('float-menu'))}
    `;
  }

  private toggleFloatMenu(anchor: HTMLElement): void {
    if (this.floatMenu) {
      this.hideFloatMenu();
      return;
    }
    const menu = document.createElement('div');
    menu.className = 'wp-float-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = this.floatMenuHtml();
    menu.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-menu-action]');
      if (!btn) {
        // 插件菜单项：由插件自己的 mount 处理，这里只负责收起菜单
        this.hideFloatMenu();
        return;
      }
      if (!this.selectedId) return;
      const action = btn.dataset.menuAction!;
      this.hideFloatMenu();
      if (action === 'replace-image') {
        this.openImageReplaceDialog(this.selectedId);
        return;
      }
      if (action === 'save-fragment') {
        this.openSaveFragmentDialog(this.selectedId);
        return;
      }
      this.runNodeAction(action, this.selectedId);
    });
    this.portal.append(menu);
    const box = anchor.getBoundingClientRect();
    menu.style.top = `${box.bottom + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(box.right - 140, window.innerWidth - 150))}px`;
    this.floatMenu = menu;
    this.mountSlot('float-menu', menu);
  }

  private rebuildFloatMenu(): void {
    if (!this.floatMenu) return;
    const anchor = this.floatBar?.querySelector<HTMLElement>('[data-float-action="more"]');
    this.hideFloatMenu();
    if (anchor) this.toggleFloatMenu(anchor);
  }

  private hideFloatMenu(): void {
    this.unmountSlot('float-menu');
    this.floatMenu?.remove();
    this.floatMenu = null;
  }

  private runNodeAction(action: string, nodeId: string): void {
    if (action === 'select-parent') {
      const parent = this.parentOf(nodeId);
      if (!parent || parent.id === this.page().root.id) {
        this.toast('已经是顶层节点');
        return;
      }
      this.selectedId = parent.id;
      this.revealedId = null;
      this.render();
      return;
    }
    if (action === 'up') this.nudge(nodeId, -1);
    else if (action === 'down') this.nudge(nodeId, 1);
    else if (action === 'duplicate') this.duplicateNode(nodeId);
    else if (action === 'delete') this.removeNode(nodeId);
  }

  /**
   * 定位悬浮工具条：位置必须落在画布可视区（`.wp-stage-scroll`）之内。
   * 元素贴边、窗口变窄、面板被拖宽时，工具条整体推进可视区而不是溢到画布外。
   */
  private positionFloatBar(): void {
    const bar = this.ensureFloatBar();
    if (!this.selectedId) this.hideFloatMenu();
    const el = this.selectedId
      ? this.canvas.querySelector<HTMLElement>(`[data-wp-id="${cssEscape(this.selectedId)}"]`)
      : null;
    if (!el) {
      bar.hidden = true;
      return;
    }
    const box = el.getBoundingClientRect();
    const scroller = el.closest<HTMLElement>('.wp-stage-scroll');
    const view = scroller?.getBoundingClientRect();
    const visible = !view || (box.bottom > view.top + 8 && box.top < view.bottom - 8);
    if (!visible || box.width === 0) {
      bar.hidden = true;
      this.hideFloatMenu();
      return;
    }
    // 先显示再量尺寸：宽度由按钮数量决定（插件插槽可能加按钮）
    bar.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = bar;
    const v = view ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
    const above = box.top - height - 6;
    // 元素顶部滚出时吸附在可视区顶部，仍可点到；完全离开才隐藏
    const top = clampInto(above >= v.top + 4 ? above : box.top + 4, v.top + 4, v.bottom - height - 4);
    const left = clampInto(box.right - width, v.left + 8, v.right - width - 8);
    bar.style.top = `${top}px`;
    bar.style.left = `${left}px`;
  }

  // ---------- 片段库（内置 + 自建） ----------

  private renderRail(): void {
    if (this.lifecycle.is('destroyed')) return;
    const main = this.root.querySelector<HTMLElement>('.wp-rail-main');
    const mainScroll = main?.scrollTop ?? 0;
    const list = this.root.querySelector<HTMLElement>('#wp-frag-list');
    const scrollTop = list?.scrollTop ?? 0;
    this.rail.render();
    if (main) main.scrollTop = mainScroll;
    const nextList = this.root.querySelector<HTMLElement>('#wp-frag-list');
    if (nextList) nextList.scrollTop = scrollTop;
    const activeId = this.panelTable.getActivePanel()?.id;
    if (activeId === 'pages' && nextList) {
      this.bindPagePanel();
    } else if (activeId === 'site' && nextList) {
      this.bindSitePanel(nextList);
      this.bindStyleSet(nextList, 'global');
      this.bindNavEditor(nextList);
    }
  }

  /** 插件 / 宿主自定义面板：按钮列 + `render` 返回的自定义内容 */
  private customPanelHtml(panel: RailPanel, pendingNodes: Array<{ panelId: string; node: HTMLElement }>): string {
    const ctx: PanelRenderContext = {
      editor: this,
      t: (key: string) => this.t(key),
      escapeHtml
    };
    const buttons = panel.buttons
      .map((button) => {
        const active =
          button.active ?? (button.command ? this.commands.isActive(button.command, this) : false);
        const attrs = Object.entries(button.attributes ?? {})
          .map(([key, value]) => `${escapeAttr(key)}="${escapeAttr(value)}"`)
          .join(' ');
        return `<button class="wp-btn wp-btn--ghost wp-panel-btn" type="button" data-panel-btn="${escapeAttr(
          panel.id
        )}::${escapeAttr(button.id)}" aria-pressed="${active}" title="${escapeAttr(button.title ?? button.label)}"${
          attrs ? ` ${attrs}` : ''
        }>${button.icon ? `<span aria-hidden="true">${escapeHtml(button.icon)}</span>` : ''}${escapeHtml(
          this.t(button.label)
        )}</button>`;
      })
      .join('');

    let custom = '';
    if (panel.id === 'pages') {
      custom = this.pagePanelHtml();
    } else if (panel.id === 'site') {
      custom = this.sitePanelHtml();
    } else if (panel.render) {
      const out = panel.render(ctx);
      if (typeof out === 'string') custom = out;
      else pendingNodes.push({ panelId: panel.id, node: out });
    }

    return `<section class="wp-rail-sec" data-panel="${escapeAttr(panel.id)}">
        ${buttons ? `<div class="wp-panel-btns">${buttons}</div>` : ''}
        ${custom || panel.render ? `<div class="wp-panel-custom" data-panel-custom="${escapeAttr(panel.id)}">${custom}</div>` : ''}
      </section>`;
  }

  /** 面板按钮点击：优先走命令注册表，其次走插件回调 */
  private runPanelButton(panelId: string, buttonId: string): void {
    const panel = this.panelTable.getPanel(panelId);
    const button = this.panelTable.getButton(panelId, buttonId);
    if (!panel || !button) return;
    if (button.command) {
      const result = this.runCommand(button.command);
      if (!result.ok) this.toast(result.missing ? `未注册的命令：${button.command}` : '命令执行失败');
    } else {
      try {
        button.onClick?.(this);
      } catch (error) {
        console.error(`[webpager] 面板按钮 ${panelId}/${buttonId} 执行失败`, error);
        this.toast('面板按钮执行失败，详见控制台');
      }
    }
    this.renderRail();
  }

  /** 折叠 / 展开片段库分类，并把状态写回工程（刷新后保持） */
  private toggleLibraryCategory(id: string): void {
    const category = this.blockTable.getCategory(id);
    if (!category) return;
    const open = !category.open;
    this.blockTable.setCategoryOpen(id, open);
    this.project.libraryOpen = { ...(this.project.libraryOpen ?? {}), [id]: open };
    this.persist();
    this.renderRail();
  }

  private applyFragFilter(raw: string): void {
    this.rail.filter(raw);
  }

  private countFragmentUsage(fragmentId: string): number {
    let total = 0;
    const visit = (node: Node) => {
      if (node.kind === 'text') return;
      if (node.fragment?.id === fragmentId || node.sourceFragmentId === fragmentId) total += 1;
      for (const child of node.children ?? []) visit(child);
      for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
    };
    for (const page of this.project.pages) visit(page.root);
    return total;
  }

  private removeAsset(assetId: string): boolean {
    const usage = this.assetUsage(assetId);
    if (usage.count > 0) {
      this.toast(this.t('还有 {count} 处引用，先删掉这些图片节点', { count: usage.count }));
      return false;
    }
    if (!this.Assets.remove(assetId)) {
      this.toast(this.t('素材不存在或删除失败'));
      return false;
    }
    this.toast(this.t('素材已删除'));
    return true;
  }

  private deleteCustomFragment(fragmentId: string): void {
    const used = this.countFragmentUsage(fragmentId);
    if (used > 0) {
      this.toast(this.t('还有 {count} 个实例在用这个片段，先把实例删掉', { count: used }));
      return;
    }
    const list = removeCustomFragment(fragmentId);
    setCustomFragments(list);
    this.renderRail();
    this.toast('已从片段库移除');
  }

  /** 受限模式导出前确认（§6.3）：说明不产出 utilities.css，用户可取消 */
  private confirmRestrictedExport(): Promise<boolean> {
    this.portal.querySelector('.wp-modal-overlay')?.remove();
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'wp-modal-overlay';
      overlay.innerHTML = `
        <div class="wp-modal" role="dialog" aria-modal="true" aria-labelledby="wp-restricted-export-title">
          <header class="wp-modal-head">
            <div>
              <h2 id="wp-restricted-export-title">${this.t('受限模式导出')}</h2>
              <p class="wp-modal-hint">${this.t('Tailwind 运行时未生效，本次导出不会产出 css/utilities.css：所有意图已落成覆盖类，报告会记 runtimeMode=restricted。确认继续？')}</p>
            </div>
            <button class="wp-icon-btn" type="button" data-close aria-label="${escapeAttr(this.t('关闭'))}">×</button>
          </header>
          <footer class="wp-modal-actions">
            <button class="wp-btn" type="button" data-close>${this.t('取消')}</button>
            <button class="wp-btn wp-btn--primary" type="button" id="wp-restricted-export-go">${this.t('仍然导出')}</button>
          </footer>
        </div>`;
      const done = (value: boolean) => {
        overlay.remove();
        resolve(value);
      };
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) done(false);
      });
      overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => done(false)));
      overlay.querySelector('#wp-restricted-export-go')?.addEventListener('click', () => done(true));
      overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') done(false);
      });
      this.portal.append(overlay);
    });
  }

  private openPasteDialog(): void {
    if (this.runtimeMode === 'restricted') {
      this.toast(this.t('受限模式下不可用：Tailwind 运行时未生效'));
      return;
    }
    this.portal.querySelector('.wp-modal-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'wp-modal-overlay';
    overlay.innerHTML = `
      <div class="wp-modal" role="dialog" aria-modal="true" aria-labelledby="wp-paste-title">
        <header class="wp-modal-head">
          <div>
            <h2 id="wp-paste-title">${this.t('粘贴 HTML 建片段')}</h2>
            <p class="wp-modal-hint">${this.t('从 tailblocks.cc 这类站点复制整段 HTML：脚本 / style / iframe 会被剥离，必须是')}<strong>${this.t('单一根元素')}</strong>${this.t('；写 ')}<code>{{param.xxx}}</code>${this.t(' 会变成可编辑参数。')}</p>
          </div>
          <button class="wp-icon-btn" type="button" data-close aria-label="${escapeAttr(this.t('关闭'))}">×</button>
        </header>
        <div class="wp-modal-body">
          <div class="wp-row">
            <label class="wp-field"><span>${this.t('片段名称')}</span>
              <input class="wp-input" id="wp-paste-name" placeholder="${escapeAttr(this.t('例如：定价区'))}" maxlength="24"></label>
            <label class="wp-field"><span>${this.t('分组')}</span>
              <select class="wp-select" id="wp-paste-group">
                <option value="content">content</option>
                <option value="nav">nav</option>
                <option value="media">media</option>
                <option value="custom">custom</option>
              </select></label>
          </div>
          <label class="wp-field"><span>HTML</span>
            <textarea class="wp-textarea wp-paste-area" id="wp-paste-html" placeholder="&lt;section class=&quot;bg-teal-50 px-6 py-20&quot;&gt;…&lt;/section&gt;"></textarea></label>
          <div class="wp-paste-msg" id="wp-paste-msg"></div>
        </div>
        <footer class="wp-modal-actions">
          <button class="wp-btn" type="button" data-close>${this.t('取消')}</button>
          <button class="wp-btn" type="button" id="wp-paste-save">${this.t('仅存入片段库')}</button>
          <button class="wp-btn wp-btn--primary" type="button" id="wp-paste-insert">${this.t('存入并插入画布')}</button>
        </footer>
      </div>`;

    const close = () => overlay.remove();
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });
    overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
    this.portal.append(overlay);

    const nameInput = overlay.querySelector<HTMLInputElement>('#wp-paste-name')!;
    const groupSelect = overlay.querySelector<HTMLSelectElement>('#wp-paste-group')!;
    const htmlInput = overlay.querySelector<HTMLTextAreaElement>('#wp-paste-html')!;
    const msg = overlay.querySelector<HTMLElement>('#wp-paste-msg')!;
    nameInput.focus();

    const submit = (insert: boolean) => {
      const result = createFragmentFromHtml({
        name: nameInput.value || '未命名片段',
        group: groupSelect.value,
        html: htmlInput.value,
        pipeline: this.parse
      });
      if (!result.ok) {
        const stats = result.sanitize
          ? `剥离脚本 ${result.sanitize.removedScripts} · 标签 ${result.sanitize.removedTags} · 属性 ${result.sanitize.removedAttrs}`
          : '';
        msg.innerHTML = `<span class="wp-chip wp-chip--error">${escapeHtml(result.code)}</span> ${escapeHtml(result.message)} ${
          stats ? `<span class="wp-paste-stats">${escapeHtml(stats)}</span>` : ''
        }`;
        return;
      }
      const list = addCustomFragment(result.record);
      setCustomFragments(list);
      this.renderRail();
      close();
      if (insert) this.insertFragment(result.fragment.id, this.page().root.id, undefined);
      const stats = result.sanitize;
      // 净化计数累计进工程，导出时写进 report.json
      this.project.sanitize = bumpSanitizeStats(this.project.sanitize, {
        scripts: stats.removedScripts,
        tags: stats.removedTags,
        attrs: stats.removedAttrs,
        styles: stats.removedStyles,
        comments: stats.removedComments,
        buttons: stats.convertedButtons,
        lazy: stats.skippedLazy
      });
      this.recordPasteWarnings(stats.warnings);
      this.persist();
      this.toast(
        `已存为片段：剥离脚本 ${stats.removedScripts} · 标签 ${stats.removedTags} · 属性 ${stats.removedAttrs} · 注释 ${stats.removedComments} · 按钮转换 ${stats.convertedButtons}`
      );
      this.render();
    };

    overlay.querySelector('#wp-paste-save')?.addEventListener('click', () => submit(false));
    overlay.querySelector('#wp-paste-insert')?.addEventListener('click', () => submit(true));
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submit(true);
    });
  }

  /** 选中节点树 → 自建片段：复用模板约定，但不跑粘贴净化（数据源是本工程已净化的节点树） */
  private openSaveFragmentDialog(nodeId: string): void {
    const node = this.nodeOf(nodeId);
    if (!node) return;
    const built = templateHtmlFromNode(node, this.project);
    const tag = node.kind === 'element' ? node.tag : 'p';
    const sourceName = node.kind === 'element' && node.sourceFragmentId ? getFragment(node.sourceFragmentId)?.name : '';
    const defaultName = (sourceName ? `${sourceName} 副本` : `${tag} 区块`).slice(0, 24);
    const defaultGroup = ['nav', 'header', 'footer'].includes(tag) ? 'nav' : 'content';
    const preview = built.html.length > 1200 ? `${built.html.slice(0, 1200)}…` : built.html;

    this.portal.querySelector('.wp-modal-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'wp-modal-overlay';
    overlay.innerHTML = `
      <div class="wp-modal wp-modal--wide" role="dialog" aria-modal="true" aria-labelledby="wp-save-frag-title">
        <header class="wp-modal-head">
          <div>
            <h2 id="wp-save-frag-title">${this.t('另存为自建片段')}</h2>
            <p class="wp-modal-hint">把当前 &lt;${escapeHtml(tag)}&gt; 连同整棵子树收进片段库。覆盖类里的样式会写成 <code>style</code>${this.t(' 内联保留，')}<code>data-wp-nav</code>${this.t(' 保留成占位（导航仍跟站点导航走）；存下来的是快照，之后与原节点不再联动。')}</p>
          </div>
          <button class="wp-icon-btn" type="button" data-close aria-label="${escapeAttr(this.t('关闭'))}">×</button>
        </header>
        <div class="wp-modal-body">
          <div class="wp-row">
            <label class="wp-field"><span>${this.t('片段名称')}</span>
              <input class="wp-input" id="wp-save-frag-name" maxlength="24" value="${escapeAttr(defaultName)}"></label>
            <label class="wp-field"><span>${this.t('分组')}</span>
              <select class="wp-select" id="wp-save-frag-group">
                ${['content', 'nav', 'media', 'custom']
                  .map((value) => `<option value="${value}" ${value === defaultGroup ? 'selected' : ''}>${value}</option>`)
                  .join('')}
              </select></label>
          </div>
          <div class="wp-row">
            <span class="wp-chip">${built.elementCount} 个元素</span>
            <span class="wp-chip ${built.inlinedStyleNodes > 0 ? '' : 'wp-chip--warn'}">${built.inlinedStyleNodes} 个节点带内联样式</span>
          </div>
          <label class="wp-field"><span>${this.t('模板预览')}</span>
            <pre class="wp-frag-preview" id="wp-save-frag-preview">${escapeHtml(preview)}</pre></label>
          <div class="wp-paste-msg" id="wp-save-frag-msg"></div>
        </div>
        <footer class="wp-modal-actions">
          <button class="wp-btn" type="button" data-close>${this.t('取消')}</button>
          <button class="wp-btn" type="button" id="wp-save-frag-insert">${this.t('存入并插入画布')}</button>
          <button class="wp-btn wp-btn--primary" type="button" id="wp-save-frag-save">${this.t('存入片段库')}</button>
        </footer>
      </div>`;

    const close = () => overlay.remove();
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });
    overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
    this.portal.append(overlay);

    const nameInput = overlay.querySelector<HTMLInputElement>('#wp-save-frag-name')!;
    const groupSelect = overlay.querySelector<HTMLSelectElement>('#wp-save-frag-group')!;
    const msg = overlay.querySelector<HTMLElement>('#wp-save-frag-msg')!;
    nameInput.focus();
    nameInput.select();

    const submit = (insert: boolean) => {
      const result = createFragmentFromTemplate({
        name: nameInput.value || defaultName,
        group: groupSelect.value,
        templateHtml: built.html
      });
      if (!result.ok) {
        msg.innerHTML = `<span class="wp-chip wp-chip--error">${escapeHtml(result.code)}</span> ${escapeHtml(result.message)}`;
        return;
      }
      const list = addCustomFragment(result.record);
      setCustomFragments(list);
      this.renderRail();
      close();
      if (insert) this.insertFragment(result.fragment.id, this.page().root.id, undefined);
      this.toast(this.t('已存为片段「{name}」：{count} 个元素', { name: result.record.name, count: built.elementCount }));
      this.render();
    };

    overlay.querySelector('#wp-save-frag-save')?.addEventListener('click', () => submit(false));
    overlay.querySelector('#wp-save-frag-insert')?.addEventListener('click', () => submit(true));
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submit(false);
    });
  }

  // ---------- 页面与导航 ----------
  private selectPage(id: string): void {
    if (!this.project.pages.some((page) => page.id === id)) return;
    const previous = this.selectedPageId;
    this.selectedPageId = id;
    // 切页后旧页面上的选中节点不再有效
    this.selectedId = null;
    this.render();
    if (previous !== id) this.events.emit('editor:page-selected', { pageId: id, previous });
  }

  private removePage(pageId: string): void {
    this.Pages.remove(pageId);
  }

  private navEditorHtml(): string {
    return this.pagesView.navEditorHtml();
  }

  private bindNavEditor(container: HTMLElement = this.inspector): void {
    this.pagesView.bindNav(container);
  }

  /** 左栏「页面与图层」：页面管理在上、画布结构树在下，页面设置 / 页面样式 / 导航收在下方折叠区 */
  private pagePanelHtml(): string {
    const pages = this.project.pages;
    const current = this.page();
    const row = (page: Page) => {
      const active = page.id === current.id;
      return `<div class="wp-page-item${active ? ' is-active' : ''}" data-page-item="${escapeAttr(page.id)}">
        <button class="wp-page-main" type="button" data-page-select="${escapeAttr(page.id)}"${
          active ? ' aria-current="page"' : ''
        } title="${escapeAttr(page.path || '/')}">
          <span class="wp-page-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5"/></svg></span>
          <span class="wp-page-text"><span class="wp-page-name">${escapeHtml(page.title)}</span><span class="wp-page-path">${escapeHtml(
            page.path || '/'
          )}</span></span>
        </button>
        <button class="wp-page-gear" type="button" data-page-settings="${escapeAttr(page.id)}" aria-label="${escapeAttr(
          this.t('页面设置')
        )}" title="${escapeAttr(this.t('页面设置'))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 0 1-4 0v-.08a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 0 1 0-4h.08A1.7 1.7 0 0 0 4.64 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64h.08A1.7 1.7 0 0 0 10.64 3V3a2 2 0 0 1 4 0v.08a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.08A1.7 1.7 0 0 0 21 10.64H21a2 2 0 0 1 0 4h-.08A1.7 1.7 0 0 0 19.4 15Z"/></svg>
        </button>
        <details class="wp-page-more">
          <summary aria-label="${escapeAttr(this.t('页面操作'))}" title="${escapeAttr(this.t('页面操作'))}">⋯</summary>
          <div class="wp-page-menu" role="menu">
            <button type="button" role="menuitem" data-page-action="rename" data-page-id="${escapeAttr(page.id)}">${this.t(
              '重命名'
            )}</button>
            <button type="button" role="menuitem" data-page-action="duplicate" data-page-id="${escapeAttr(page.id)}">${this.t(
              '复制页面'
            )}</button>
            <button type="button" role="menuitem" data-page-action="delete" data-page-id="${escapeAttr(page.id)}"${
              pages.length > 1 ? '' : ' disabled'
            }>${this.t('page.delete')}</button>
          </div>
        </details>
      </div>`;
    };

    const root = current.root;
    return `<div class="wp-pages-panel">
      <section class="wp-pages-block" data-pages-block>
        <div class="wp-pages-head">
          <span class="wp-pages-title">${this.t('页面')}</span>
          <span class="wp-chip">${pages.length}</span>
          <button class="wp-icon-btn wp-pages-add" type="button" data-page-add aria-label="${escapeAttr(
            this.t('新增页面')
          )}" title="${escapeAttr(this.t('新增页面'))}">+</button>
        </div>
        <div class="wp-page-list" data-page-list>${pages.map(row).join('')}</div>
      </section>
      <section class="wp-layers-block" data-layers-block>
        <div class="wp-pages-head">
          <span class="wp-pages-title">${this.t('section.layers')}</span>
          <span class="wp-chip">${this.countLayerNodes(root as ElementNode)}</span>
        </div>
        <div class="wp-layer-tree" data-layer-tree role="tree">
          <div class="wp-layer-row wp-layer-root" style="--depth:0">
            <button class="wp-layer-arrow" type="button" data-layer-toggle="${escapeAttr(root.id)}" aria-expanded="${
              this.layerCollapsed.has(root.id) ? 'false' : 'true'
            }" aria-label="${escapeAttr(this.t('展开 / 折叠'))}">${
              this.layerCollapsed.has(root.id) ? '▸' : '▾'
            }</button>
            <button class="wp-layer-main" type="button" data-layer-root title="${escapeAttr(current.title)}">
              <span class="wp-layer-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg></span>
              <span class="wp-layer-name">Body</span>
            </button>
          </div>
          <div class="wp-layer-children">${
            this.layerCollapsed.has(root.id)
              ? ''
              : (root as ElementNode).children?.some((child) => child.kind === 'element') ||
                  Object.keys((root as ElementNode).slots ?? {}).length
                ? this.layerChildrenHtml(root as ElementNode, 1)
                : `<div class="wp-layer-empty">${this.t('画布里还没有内容')}</div>`
          }</div>
        </div>
      </section>
    </div>`;
  }

  /** 左栏「站点设置」：站点基础信息、主题摘要、导航与全局样式集；页面相关项不放在这里 */
  private sitePanelHtml(): string {
    return sitePanelHtml({ t: (key) => this.t(key), name: this.project.name, site: this.project.site ?? {}, themeHtml: siteThemeSummaryHtml({ t: (key) => this.t(key), theme: this.theme() }), navHtml: this.navEditorHtml(), stylesHtml: this.styleSetPanelHtml('global', true) });
  }

  private countLayerNodes(node: ElementNode): number {
    let count = 1;
    for (const child of node.children ?? []) if (child.kind === 'element') count += this.countLayerNodes(child);
    for (const list of Object.values(node.slots ?? {})) {
      for (const child of list) if (child.kind === 'element') count += this.countLayerNodes(child);
    }
    return count;
  }

  private layerChildrenHtml(node: ElementNode, depth: number): string {
    const rows: string[] = [];
    for (const child of node.children ?? []) {
      if (child.kind === 'element') rows.push(this.layerNodeHtml(child, depth));
    }
    // 插槽内容不是 children，单独标出来，仍然可以被点选
    for (const [slot, list] of Object.entries(node.slots ?? {})) {
      for (const child of list) {
        if (child.kind !== 'element') continue;
        rows.push(this.layerNodeHtml(child, depth, slot));
      }
    }
    return rows.join('');
  }

  private layerNodeHtml(node: ElementNode, depth: number, slot?: string): string {
    const hasChildren = (node.children ?? []).some((child) => child.kind === 'element') || Boolean(
      node.slots && Object.values(node.slots).some((list) => list.some((child) => child.kind === 'element'))
    );
    const collapsed = this.layerCollapsed.has(node.id);
    const name = node.name?.trim();
    const selected = this.selectedId === node.id;
    return `<div class="wp-layer-node" data-layer-node="${escapeAttr(node.id)}">
      <div class="wp-layer-row${selected ? ' is-selected' : ''}" style="--depth:${depth}" role="treeitem" aria-level="${depth + 1}" aria-expanded="${
        hasChildren ? (!collapsed).toString() : ''
      }">
        ${
          hasChildren
            ? `<button class="wp-layer-arrow" type="button" data-layer-toggle="${escapeAttr(node.id)}" aria-label="${escapeAttr(
                this.t('展开 / 折叠')
              )}">${collapsed ? '▸' : '▾'}</button>`
            : `<span class="wp-layer-arrow" aria-hidden="true"></span>`
        }
        <button class="wp-layer-main" type="button" data-layer-select="${escapeAttr(node.id)}" title="${escapeAttr(
          `<${node.tag}>${name ? ` ${name}` : ''}`
        )}">
          <span class="wp-layer-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m8 5-4 7 4 7"/><path d="m16 5 4 7-4 7"/></svg></span>
          <span class="wp-layer-name">${escapeHtml(name || node.tag)}</span>
          ${name ? `<span class="wp-layer-tag">${escapeHtml(node.tag)}</span>` : ''}
          ${slot ? `<span class="wp-layer-slot">${escapeHtml(slot)}</span>` : ''}
        </button>
      </div>
      ${
        hasChildren && !collapsed
          ? `<div class="wp-layer-children" role="group">${this.layerChildrenHtml(node, depth + 1)}</div>`
          : ''
      }
    </div>`;
  }

  /** 页面列表 / 图层树的事件：整块委托，重绘后重新绑定即可 */
  private bindPagePanel(): void {
    const list = this.root.querySelector<HTMLElement>('[data-page-list]');
    list?.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const settings = target.closest<HTMLElement>('[data-page-settings]');
      if (settings?.dataset.pageSettings) {
        this.openPageSettingsDrawer(settings.dataset.pageSettings);
        return;
      }
      const select = target.closest<HTMLElement>('[data-page-select]');
      if (select?.dataset.pageSelect) {
        this.selectPage(select.dataset.pageSelect);
        return;
      }
      const action = target.closest<HTMLButtonElement>('[data-page-action]');
      if (action && !action.disabled) {
        const id = action.dataset.pageId ?? '';
        if (action.dataset.pageAction === 'rename') this.focusPageTitle(id);
        else if (action.dataset.pageAction === 'duplicate') {
          this.Pages.duplicate(id);
          this.renderRail();
          this.toast(this.t('已复制页面'));
        } else if (action.dataset.pageAction === 'delete') this.removePage(id);
      }
    });
    this.root.querySelector('[data-page-add]')?.addEventListener('click', () => {
      this.Pages.add();
      this.renderRail();
      this.toast(this.t('已新增页面'));
    });

    const tree = this.root.querySelector<HTMLElement>('[data-layer-tree]');
    tree?.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const toggle = target.closest<HTMLElement>('[data-layer-toggle]');
      if (toggle?.dataset.layerToggle) {
        const id = toggle.dataset.layerToggle;
        if (this.layerCollapsed.has(id)) this.layerCollapsed.delete(id);
        else this.layerCollapsed.add(id);
        this.renderRail();
        return;
      }
      const row = target.closest<HTMLElement>('[data-layer-select]');
      if (row?.dataset.layerSelect) {
        this.Selection.set(row.dataset.layerSelect);
        return;
      }
      if (target.closest('[data-layer-root]')) {
        this.Selection.clear();
        this.render();
      }
    });
  }

  /** 让页面设置里的标题输入框获得焦点（重命名菜单用） */
  private focusPageTitle(pageId: string): void {
    this.openPageSettingsDrawer(pageId, 'name');
  }

  /** 样式集面板：按作用域只显示本页规则或全局规则，可改选择器 / 改声明 / 删规则 / 新增 */
  private styleSetPanelHtml(scope: 'page' | 'global', open = false): string {
    const page = this.page();
    const rules = scope === 'global' ? this.project.globalStyles ?? [] : page.styles ?? [];
    const title = scope === 'global' ? this.t('全局样式集') : this.t('本页样式集');
    const hint =
      scope === 'global'
        ? `${this.t('跨页共享，导出并进 ')}<code>css/site.css</code>${this.t('；选择器可用 ')}<code>.wp-n-&lt;节点&gt;</code>${this.t('。')}`
        : `${this.t('只影响当前页面，导出成 ')}<code>css/pages/…css</code>${this.t('；选择器可用 ')}<code>.wp-n-&lt;节点&gt;</code>${this.t('。')}`;
    const row = (rule: StyleRule) => `
      <div class="wp-rule" data-rule-scope="${scope}" data-rule-id="${escapeAttr(rule.id)}">
        <div class="wp-rule-head">
          <input class="wp-input wp-rule-selector" data-rule-selector value="${escapeAttr(rule.selector)}" aria-label="${escapeAttr(this.t('选择器'))}">
          <button class="wp-icon-btn wp-icon-btn--danger" type="button" data-rule-del title="${escapeAttr(this.t('删除规则'))}">✕</button>
        </div>
        <textarea class="wp-textarea wp-rule-decls" data-rule-decls rows="3" spellcheck="false">${escapeHtml(
          declsToText(rule.decls)
        )}</textarea>
      </div>`;
    return `<details class="wp-section"${open ? ' open' : ''}><summary>${title} <span class="wp-chip">${rules.length}</span></summary>
      <div class="wp-section-body">
        <p class="wp-empty-hint">${hint}</p>
        ${rules.map(row).join('')}
        ${
          rules.length
            ? ''
            : `<p class="wp-empty-hint wp-rule-empty">${this.t('还没有规则；下面写一条选择器和声明就会立即生效。')}</p>`
        }
        <div class="wp-rule-add">
          <input class="wp-input" id="wp-rule-selector" placeholder="${escapeAttr(this.t('选择器，如 .hero / section > h1 / .wp-n-n_abc'))}" aria-label="${escapeAttr(this.t('新规则选择器'))}">
          <textarea class="wp-textarea" id="wp-rule-decls" rows="2" spellcheck="false" placeholder="color: #0f766e;&#10;font-size: 1.25rem;"></textarea>
          <button class="wp-btn" type="button" id="wp-rule-add">${this.t('添加规则')}</button>
        </div>
      </div>
    </details>`;
  }

  // ---------- 页面设置抽屉 ----------

  private pageImagePreviewHtml(assetId: string | undefined, field: string): string {
    const src = assetId ? this.assetSrcById(assetId) : '';
    return `<span class="wp-page-drawer-thumb" data-page-preview="${escapeAttr(field)}">${
      src ? `<img src="${escapeAttr(src)}" alt="">` : '<span aria-hidden="true">▧</span>'
    }</span>`;
  }

  private pageImageFieldHtml(opts: {
    label: string;
    hint: string;
    field: 'faviconAssetId' | 'socialImageAssetId';
    assetId?: string;
  }): string {
    return `<div class="wp-page-drawer-field">
      <span class="wp-page-drawer-label">${escapeHtml(opts.label)}</span>
      <p class="wp-page-drawer-hint">${escapeHtml(opts.hint)}</p>
      <input type="hidden" data-page-field="${opts.field}" value="${escapeAttr(opts.assetId ?? '')}">
      <div class="wp-page-drawer-image">
        ${this.pageImagePreviewHtml(opts.assetId, opts.field)}
        <button class="wp-btn wp-btn--sm" type="button" data-page-pick="${opts.field}">${this.t('选择图片')}</button>
        <button class="wp-btn wp-btn--ghost wp-btn--sm wp-page-drawer-clear" type="button" data-page-clear="${opts.field}">${this.t('清除')}</button>
      </div>
    </div>`;
  }

  private pageDrawerHtml(page: Page): string {
    const meta = page.meta ?? {};
    const pages = this.project.pages;
    const isHome = pages[0]?.id === page.id;
    return `<button class="wp-page-drawer-scrim" type="button" data-page-drawer-close aria-label="${escapeAttr(
      this.t('关闭')
    )}" tabindex="-1"></button>
    <aside class="wp-page-drawer" role="dialog" aria-modal="true" aria-label="${escapeAttr(this.t('页面设置'))}" data-page-id="${escapeAttr(
      page.id
    )}">
      <header class="wp-page-drawer-head">
        <h2>${this.t('页面设置')}</h2>
        <button class="wp-icon-btn" type="button" data-page-drawer-close aria-label="${escapeAttr(this.t('关闭'))}" title="${escapeAttr(
          this.t('关闭')
        )}">×</button>
      </header>
      <div class="wp-page-drawer-body">
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('页面')}</span>
          <select class="wp-select" data-page-drawer-select>
            ${pages
              .map(
                (item) =>
                  `<option value="${escapeAttr(item.id)}"${item.id === page.id ? ' selected' : ''}>${escapeHtml(
                    item.title
                  )}</option>`
              )
              .join('')}
          </select>
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('名称')}</span>
          <p class="wp-page-drawer-hint">${this.t('显示在页面标签与页面列表里的名字。')}</p>
          <input class="wp-input" data-page-field="name" maxlength="80" value="${escapeAttr(page.title)}">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('页面路径')}</span>
          <p class="wp-page-drawer-hint">${this.t(isHome ? '首页路径固定为 /。' : '以 / 开头的站内路径，例如 /about。')}</p>
          <input class="wp-input" data-page-field="path" value="${escapeAttr(page.path || '/')}"${
            isHome ? ' disabled' : ''
          } placeholder="/about">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('标题')}</span>
          <p class="wp-page-drawer-hint">${this.t('浏览器标签页上显示的标题。')}</p>
          <input class="wp-input" data-page-field="title" placeholder="${escapeAttr(page.title)}" value="${escapeAttr(meta.title ?? '')}">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('描述')}</span>
          <p class="wp-page-drawer-hint">${this.t('页面内容的一句话摘要。')}</p>
          <textarea class="wp-textarea" data-page-field="description" rows="3">${escapeHtml(
            meta.description ?? ''
          )}</textarea>
        </label>
        ${this.pageImageFieldHtml({
          label: this.t('网站图标'),
          hint: this.t('显示在浏览器标签页上的小图标。'),
          field: 'faviconAssetId',
          assetId: meta.faviconAssetId
        })}
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('关键词')}</span>
          <p class="wp-page-drawer-hint">${this.t('用逗号分隔，概括页面内容的词或短语。')}</p>
          <input class="wp-input" data-page-field="keywords" value="${escapeAttr(meta.keywords ?? '')}">
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('社交标题')}</span>
          <p class="wp-page-drawer-hint">${this.t('分享到社交网络时显示的标题。')}</p>
          <input class="wp-input" data-page-field="socialTitle" value="${escapeAttr(meta.socialTitle ?? '')}">
        </label>
        ${this.pageImageFieldHtml({
          label: this.t('社交图片'),
          hint: this.t('分享到社交网络时显示的图片。'),
          field: 'socialImageAssetId',
          assetId: meta.socialImageAssetId
        })}
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('社交描述')}</span>
          <p class="wp-page-drawer-hint">${this.t('分享到社交网络时显示的摘要。')}</p>
          <textarea class="wp-textarea" data-page-field="socialDescription" rows="3">${escapeHtml(
            meta.socialDescription ?? ''
          )}</textarea>
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('自定义 HTML Head')}</span>
          <p class="wp-page-drawer-hint">${this.t('插入导出页 head 末尾，例如 meta、样式表或脚本。')}</p>
          <textarea class="wp-textarea wp-page-drawer-code" data-page-field="customHead" rows="7" spellcheck="false">${escapeHtml(
            meta.customHead ?? ''
          )}</textarea>
        </label>
        <label class="wp-page-drawer-field">
          <span class="wp-page-drawer-label">${this.t('自定义 HTML Body')}</span>
          <p class="wp-page-drawer-hint">${escapeHtml(this.t('插入导出页 </body> 之前，例如统计脚本或埋点代码。'))}</p>
          <textarea class="wp-textarea wp-page-drawer-code" data-page-field="customBody" rows="7" spellcheck="false">${escapeHtml(
            meta.customBody ?? ''
          )}</textarea>
        </label>
        <div class="wp-page-drawer-styles">${this.styleSetPanelHtml('page', true)}</div>
      </div>
      <footer class="wp-page-drawer-foot">
        <button class="wp-btn wp-page-drawer-save" type="button" data-page-drawer-save>${this.t('更新')}</button>
      </footer>
    </aside>`;
  }

  private openPageSettingsDrawer(pageId: string, focusField?: string): void {
    const page = this.project.pages.find((item) => item.id === pageId);
    if (!page) return;
    if (this.page().id !== pageId) this.selectPage(pageId);
    this.closePageSettingsDrawer();
    this.drawerPageId = pageId;

    const layer = document.createElement('div');
    layer.className = 'wp-page-drawer-layer';
    layer.dataset.pageId = pageId;
    layer.innerHTML = this.pageDrawerHtml(page);
    this.root.appendChild(layer);
    this.bindPageDrawer(layer);
    requestAnimationFrame(() => layer.classList.add('is-open'));
    if (focusField) {
      requestAnimationFrame(() => layer.querySelector<HTMLInputElement>(`[data-page-field="${focusField}"]`)?.focus());
    }
  }

  private closePageSettingsDrawer(): void {
    this.root.querySelectorAll('.wp-page-drawer-layer').forEach((node) => node.remove());
    this.drawerPageId = null;
  }

  private siteThemeDrawer(): SiteThemeDrawer {
    return (this.siteThemeUi ??= createSiteThemeDrawer({ root: this.root, t: (key) => this.t(key), themePanel: () => this.themePanelHtml(), bindPanel: (container, rerender) => this.bindThemePanel(container, rerender), onClose: () => this.panelTable.getActivePanel()?.id === 'site' && this.renderRail() }));
  }

  private bindPageDrawer(layer: HTMLElement): void {
    layer.querySelectorAll('[data-page-drawer-close]').forEach((button) => {
      button.addEventListener('click', () => this.closePageSettingsDrawer());
    });
    layer.querySelector<HTMLSelectElement>('[data-page-drawer-select]')?.addEventListener('change', (event) => {
      const id = (event.target as HTMLSelectElement).value;
      this.openPageSettingsDrawer(id);
    });
    layer.querySelector('[data-page-drawer-save]')?.addEventListener('click', () => this.savePageDrawer(layer));
    layer.querySelectorAll<HTMLElement>('[data-page-pick]').forEach((button) => {
      button.addEventListener('click', () => this.openPageImagePicker(button.dataset.pagePick as 'faviconAssetId' | 'socialImageAssetId'));
    });
    layer.querySelectorAll<HTMLElement>('[data-page-clear]').forEach((button) => {
      button.addEventListener('click', () => {
        const field = button.dataset.pageClear ?? '';
        const input = layer.querySelector<HTMLInputElement>(`[data-page-field="${field}"]`);
        if (input) input.value = '';
        const preview = layer.querySelector<HTMLElement>(`[data-page-preview="${field}"]`);
        if (preview) preview.innerHTML = '<span aria-hidden="true">▧</span>';
      });
    });
    const pageId = layer.dataset.pageId ?? '';
    this.bindStyleSet(layer, 'page', () => {
      if (!pageId) return;
      const scrollTop = layer.querySelector<HTMLElement>('.wp-page-drawer-body')?.scrollTop ?? 0;
      this.openPageSettingsDrawer(pageId);
      requestAnimationFrame(() => {
        const body = this.root.querySelector<HTMLElement>('.wp-page-drawer-body');
        if (body) body.scrollTop = scrollTop;
      });
    });
  }

  private savePageDrawer(layer: HTMLElement): void {
    const pageId = layer.dataset.pageId ?? this.drawerPageId;
    if (!pageId) return;
    const value = (field: string) =>
      layer.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-page-field="${field}"]`)?.value ?? '';
    const name = value('name').trim();
    if (!name) {
      this.toast(this.t('页面名称不能为空'));
      return;
    }
    const pages = this.project.pages;
    const target = pages.find((item) => item.id === pageId);
    if (!target) return;
    const isHome = pages[0]?.id === pageId;
    const rawPath = isHome ? '/' : value('path').trim();
    const nextPath = rawPath ? normalizePath(rawPath) : target.path;
    if (!/^\/[^\s?#]*$/.test(nextPath) || nextPath.includes('//')) {
      this.toast(this.t('页面路径只能是以 / 开头的站内路径，不能包含空格、? 或 #'));
      return;
    }
    if (pages.some((item) => item.id !== pageId && normalizePath(item.path) === nextPath)) {
      this.toast(this.t('这个页面路径已经被其他页面占用'));
      return;
    }
    const nextMeta = {
      title: value('title').trim(),
      description: value('description').trim(),
      faviconAssetId: value('faviconAssetId'),
      keywords: value('keywords').trim(),
      socialTitle: value('socialTitle').trim(),
      socialImageAssetId: value('socialImageAssetId'),
      socialDescription: value('socialDescription').trim(),
      customHead: value('customHead'),
      customBody: value('customBody')
    };
    this.commitSnapshot('pages', () => {
      const page = this.project.pages.find((item) => item.id === pageId);
      if (!page) return;
      page.title = name.slice(0, 80);
      page.path = nextPath;
      page.meta = { ...page.meta, ...nextMeta };
    });
    this.closePageSettingsDrawer();
    this.toast(this.t('页面设置已更新'));
  }

  private openPageImagePicker(field: 'faviconAssetId' | 'socialImageAssetId'): void {
    const assets = this.Assets.list();
    const tiles = assets
      .map((asset) => {
        const src = this.assetSrcById(asset.id);
        return `<button type="button" class="wp-img-pick" data-pick-page-asset="${escapeAttr(asset.id)}" title="${escapeAttr(
          asset.fileName
        )}">
          <span class="wp-img-pick-thumb">${src ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(asset.alt)}" loading="lazy">` : '▧'}</span>
          <span class="wp-img-pick-name">${escapeHtml(asset.fileName)}</span>
        </button>`;
      })
      .join('');
    const body = this.Modal.open({
      title: this.t('选择图片'),
      content: `<div class="wp-img-picker">
        ${assets.length ? `<div class="wp-img-picker-grid">${tiles}</div>` : `<p class="wp-empty-hint">${this.t(
          '素材库还没有图片，先到素材库上传一张吧。'
        )}</p>`}
      </div>`,
      actions: [{ label: this.t('打开素材库'), tone: 'ghost', onClick: () => this.setActivePanel('assets') }]
    });
    for (const tile of body.querySelectorAll<HTMLElement>('[data-pick-page-asset]')) {
      tile.addEventListener('click', () => {
        const assetId = tile.dataset.pickPageAsset ?? '';
        const layer = this.root.querySelector<HTMLElement>('.wp-page-drawer-layer');
        const input = layer?.querySelector<HTMLInputElement>(`[data-page-field="${field}"]`);
        if (input) input.value = assetId;
        const preview = layer?.querySelector<HTMLElement>(`[data-page-preview="${field}"]`);
        const src = this.assetSrcById(assetId);
        if (preview) preview.innerHTML = src ? `<img src="${escapeAttr(src)}" alt="">` : '<span aria-hidden="true">▧</span>';
        this.Modal.close();
      });
    }
  }

  // ---------- 站点主题（全局样式） ----------

  /** 主题读取一律走 normalizeTheme：老工程没有 theme 字段时自动补默认值 */
  private theme(): SiteTheme {
    return normalizeTheme(this.project.theme);
  }

  /**
   * 主题里的一行控件。`data-theme` 是扁平路径（`colors.primary` / `headings.h2.fontSize`），
   * 事件绑定时按路径写回，不用为每个字段写一段绑定。
   */
  private themeRowHtml(
    path: string,
    label: string,
    kind: ThemeFieldKind,
    extra: { hint?: string; options?: Array<[string, string]> } = {}
  ): string {
    const theme = this.theme();
    const value = getThemeValue(theme, path);
    const fallback = getThemeValue(DEFAULT_THEME, path) || (kind === 'color' ? '#000000' : '');
    const data = `data-theme="${path}" data-theme-kind="${kind}" data-theme-fallback="${escapeAttr(fallback)}"`;
    const control = extra.options
      ? `<select class="wp-select wp-css-input" ${data}>${extra.options
          .map(([optionValue, optionLabel]) => `<option value="${optionValue}" ${value === optionValue ? 'selected' : ''}>${escapeHtml(this.t(optionLabel))}</option>`)
          .join('')}</select>`
      : `<input class="wp-input wp-css-input" ${data} value="${escapeAttr(value)}" placeholder="${escapeAttr(extra.hint ?? '')}">`;
    const picker =
      kind === 'color'
        ? `<input class="wp-css-color" type="color" data-theme-pick="${path}" value="${hexColorOf(resolveColorPreview(theme, value))}" aria-label="${escapeAttr(this.t(label + ' 取色'))}">`


        : '';
    return `<div class="wp-css-row ${value ? 'is-set' : ''}">
      <label class="wp-css-label" title="${escapeAttr(path)}">${escapeHtml(this.t(label))}</label>
      <span class="wp-css-controls">${control}${picker}
        <button class="wp-css-reset" type="button" data-theme-reset="${path}" title="${escapeAttr(this.t('恢复默认值'))}">↺</button>
      </span>
    </div>`;
  }

  /** 站点主题面板：色彩 / 正文 / 标题 / 按钮 / 链接 / 边框，字段对齐 GrapesJS Studio 的 Global Styles */
  private themePanelHtml(): string {
    const theme = this.theme();
    const colorKeys: Array<[string, string]> = [['colors.primary', '主色'], ['colors.secondary', '辅色'], ['colors.accent', '强调'], ['colors.success', '成功'], ['colors.warning', '警告'], ['colors.error', '错误']];

    const swatches = colorKeys
      .map(([path, label]) => {
        const value = getThemeValue(theme, path);
        return `<div class="wp-theme-swatch" data-theme-swatch="${path}">
          <span class="wp-theme-chip" style="background:${escapeAttr(resolveColorPreview(theme, value))}"></span>
          <div class="wp-theme-swatch-body">
            <span class="wp-theme-swatch-label">${label}</span>
            ${this.themeRowHtml(path, '数值', 'color', { hint: '#0d9488 或 var(--…)' })}
          </div>
        </div>`;
      })
      .join('');

    const headingBlocks = HEADING_LABELS.map(([key, label]) => {
      const fontSize = getThemeValue(theme, `headings.${key}.fontSize`);
      return `<details class="wp-css-group">
        <summary>${label}<span class="wp-chip">${escapeHtml(fontSize)}</span></summary>
        <div class="wp-css-body">
          ${this.themeRowHtml(`headings.${key}.color`, '颜色', 'color', { hint: '留空则继承正文颜色' })}
          ${this.themeRowHtml(`headings.${key}.fontSize`, '字号', 'length')}
          ${this.themeRowHtml(`headings.${key}.lineHeight`, '行高', 'raw')}
          ${this.themeRowHtml(`headings.${key}.fontWeight`, '字重', 'weight', { options: WEIGHT_OPTIONS })}
        </div>
      </details>`;
    }).join('');

    const active = matchPreset(theme);
    const presets = THEME_PRESETS.map((preset) => {
      const dots = [
        preset.patch.colors?.primary ?? theme.colors.primary,
        preset.patch.colors?.accent ?? theme.colors.accent,
        preset.patch.dark?.background ?? preset.patch.body?.background ?? theme.body.background,
        preset.patch.body?.color ?? theme.body.color
      ]
        .map((color) => `<i style="background:${escapeAttr(color)}"></i>`)
        .join('');
      const schemeLabel =
        preset.scheme === 'dark' ? this.t('深色') : preset.scheme === 'auto' ? this.t('跟随') : this.t('浅色');
      return `<button class="wp-preset ${active?.id === preset.id ? 'is-active' : ''}" type="button"
        data-theme-preset="${preset.id}" aria-pressed="${active?.id === preset.id}" title="${escapeAttr(this.t(preset.note))}">
        <span class="wp-preset-dots">${dots}</span>
        <span class="wp-preset-meta">
          <span class="wp-preset-name">${escapeHtml(this.t(preset.name))}</span>
          <span class="wp-preset-note">${schemeLabel} · ${escapeHtml(this.t(preset.note))}</span>
        </span>
      </button>`;
    }).join('');

    const scheme = theme.scheme;
    const toggleCount = this.themeToggleIds().length;
    const schemeSeg = SCHEME_OPTIONS.map(
      ([value, label, hint]) => `<button class="wp-scheme-opt ${scheme === value ? 'is-active' : ''}" type="button"
        data-theme-scheme="${value}" aria-checked="${scheme === value}" role="radio" title="${escapeAttr(hint)}">${label}</button>`
    ).join('');

    return `
      <details class="wp-section" open>
        <summary>${this.t('配色方案')}<span class="wp-chip">${THEME_PRESETS.length} 套</span></summary>
        <div class="wp-section-body">
          <div class="wp-preset-grid">${presets}</div>
          <span class="wp-empty-hint">${this.t('套用只换配色，字号、字体、圆角与标题排版保持你当前设置；之后可以逐项微调。')}</span>
        </div>
      </details>
      <details class="wp-section" open>
        <summary>${this.t('色彩模式')}<span class="wp-chip">${SCHEME_LABEL[scheme]}</span></summary>
        <div class="wp-section-body">
          <div class="wp-scheme-seg" role="radiogroup" aria-label="${escapeAttr(this.t('色彩模式'))}">${schemeSeg}</div>
          <span class="wp-empty-hint">${
            scheme === 'auto'
              ? '导出后由浏览器的 <code>prefers-color-scheme</code> 决定；画布按当前系统偏好预览。'
              : scheme === 'dark'
                ? '站点固定深色；下方「深色模式」的三项决定底色、文字与边框。'
                : scheme === 'switch'
                  ? `页面上放一个切换按钮（<code>.wp-theme-toggle</code>），访问者自己点；首次跟随系统，选过就记住。<code>dark:</code> 工具类跟着 <code>&lt;html class="dark"&gt;</code> 一起翻。`
                  : '站点固定浅色；深色值仍会保留，切到深色模式即可用。'
          }</span>
          ${scheme === 'switch' ? `<div class="wp-theme-actions">
            <button class="wp-btn" type="button" id="wp-place-toggle">${toggleCount ? '重新放置切换按钮' : '在页面上放切换按钮'}</button>
            <span class="wp-empty-hint">${toggleCount ? `已放置 ${toggleCount} 个` : '会插进页面的 header 末尾，没有 header 就插到页面顶部'}</span>
          </div>` : ''}
        </div>
      </details>
      <details class="wp-section" open>
        <summary>${this.t('色彩')}<span class="wp-chip">${this.t('色彩数', { count: 6 })}</span></summary>
        <div class="wp-section-body"><div class="wp-theme-grid">${swatches}</div>
          <span class="wp-empty-hint">${this.t('主色会串起按钮、链接、表单焦点；所有色值同时落成 ')}<code>--wp-color-*</code>${this.t(' 变量，自己写的样式也能直接引用。')}</span>
        </div>
      </details>
      <details class="wp-section" open>
        <summary>${this.t('正文')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('body.background', '页面背景', 'color')}
          ${this.themeRowHtml('body.color', '文字颜色', 'color')}
          ${this.themeRowHtml('body.fontSize', '字号', 'length')}
          ${this.themeRowHtml('body.lineHeight', '行高', 'raw', { hint: '1.6' })}
          ${this.themeRowHtml('body.fontFamily', '字体', 'font', { hint: 'system-ui, sans-serif' })}
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.t('深色模式 ')}<span class="wp-chip">${this.t('底色 · 文字 · 边框')}</span></summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('dark.background', '深色底色', 'color')}
          ${this.themeRowHtml('dark.color', '深色文字', 'color')}
          ${this.themeRowHtml('dark.border', '深色边框', 'color')}
          <span class="wp-empty-hint">${this.t('深色模式只换这三项，主色与强调色沿用「色彩」里的值——所以选方案时要注意它在深浅两种底上都够亮 / 够暗。')}</span>
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.t('标题 ')}<span class="wp-chip">H1–H6</span></summary>
        <div class="wp-section-body wp-css-panel">${headingBlocks}</div>
      </details>
      <details class="wp-section">
        <summary>${this.t('按钮')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('button.background', '背景', 'color', { hint: '默认跟随主色' })}
          ${this.themeRowHtml('button.color', '文字', 'color')}
          ${this.themeRowHtml('button.radius', '圆角', 'length')}
          ${this.themeRowHtml('button.fontWeight', '字重', 'weight', { options: WEIGHT_OPTIONS })}
          <span class="wp-empty-hint">${this.t('作用在基础组件里的 ')}<code>.wp-t-btn</code>${this.t('；自带类名的按钮不受影响。')}</span>
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.t('链接')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('link.color', '颜色', 'color', { hint: '默认跟随主色' })}
          ${this.themeRowHtml('link.decoration', '下划线', 'decoration', {
            options: [
              ['none', '无'],
              ['underline', '下划线']
            ]
          })}
        </div>
      </details>
      <details class="wp-section">
        <summary>${this.t('边框')}</summary>
        <div class="wp-section-body">
          ${this.themeRowHtml('border.color', '颜色', 'color')}
          ${this.themeRowHtml('border.radius', '圆角', 'length')}
        </div>
      </details>
      <div class="wp-theme-actions">
        <button class="wp-btn" type="button" id="wp-theme-reset-all">${this.t('恢复默认主题')}</button>
        <span class="wp-empty-hint">${this.t('主题只写“元素默认值”，节点上的类名与样式面板永远优先。')}</span>
      </div>`;
  }

  private bindThemePanel(container: HTMLElement, rerender: () => void): void {
    // 套用方案：整份主题入一次撤销
    for (const button of container.querySelectorAll<HTMLElement>('[data-theme-preset]')) {
      button.addEventListener('click', () => {
        const id = button.dataset.themePreset ?? '';
        const preset = getPreset(id);
        if (!preset) return;
        this.commitTheme((theme) => applyPreset(theme, preset));
        rerender();
        this.toast(this.t('已套用「{name}」', { name: preset.name }));
      });
    }

    // 色彩模式：浅色 / 深色 / 跟随系统 / 页内切换
    for (const button of container.querySelectorAll<HTMLElement>('[data-theme-scheme]')) {
      button.addEventListener('click', () => {
        const scheme = button.dataset.themeScheme ?? '';
        if (scheme === this.theme().scheme) return;
        if (!SCHEMES.includes(scheme as ThemeScheme)) return;
        this.commitTheme((theme) => ({ ...theme, scheme: scheme as ThemeScheme }));
        // 选「页内切换」就顺手把按钮放上去，用户不用再找一次；已放过的只重渲染面板
        if (scheme === 'switch') this.previewDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        rerender();
        if (scheme === 'switch' && this.themeToggleIds().length === 0) this.placeThemeToggle();
      });
    }

    container.querySelector<HTMLElement>('#wp-place-toggle')?.addEventListener('click', () => {
      if (this.themeToggleIds().length > 0) {
        this.toast('页面上已有切换按钮，直接在画布上点它就能预览');
        return;
      }
      this.placeThemeToggle();
    });

    for (const control of container.querySelectorAll<HTMLElement>('[data-theme]')) {
      const path = control.dataset.theme ?? '';
      const kind = (control.dataset.themeKind ?? 'raw') as ThemeFieldKind;
      const fallback = control.dataset.themeFallback ?? '';
      control.addEventListener('change', () => {
        const raw = control instanceof HTMLInputElement || control instanceof HTMLSelectElement ? control.value : '';
        const next = sanitizeThemeField(kind, raw, fallback);
        this.commitTheme((theme) => setThemeValue(theme, path, next));
        this.syncThemeRow(path, next, container);
      });
    }

    // 取色器要实时跟手：`input` 每次拖动都触发，change 只在松手时触发
    for (const picker of container.querySelectorAll<HTMLInputElement>('[data-theme-pick]')) {
      const path = picker.dataset.themePick ?? '';
      picker.addEventListener('input', () => {
        this.commitTheme((theme) => setThemeValue(theme, path, picker.value));
        this.syncThemeRow(path, picker.value, container);
      });
    }

    for (const button of container.querySelectorAll<HTMLElement>('[data-theme-reset]')) {
      button.addEventListener('click', () => {
        const path = button.dataset.themeReset ?? '';
        const fallback = getThemeValue(DEFAULT_THEME, path);
        this.commitTheme((theme) => setThemeValue(theme, path, fallback));
        this.syncThemeRow(path, fallback, container);
      });
    }

    container.querySelector<HTMLElement>('#wp-theme-reset-all')?.addEventListener('click', () => {
      this.commitTheme(() => structuredClone(DEFAULT_THEME));
      rerender();
      this.toast('已恢复默认主题');
    });
  }

  /** 不重绘面板，只把同行控件与色卡对齐到新值——否则每改一项都会丢焦点 */
  private syncThemeRow(path: string, value: string, container: HTMLElement): void {
    const preview = resolveColorPreview(this.theme(), value);
    for (const el of container.querySelectorAll<HTMLElement>(`[data-theme="${path}"], [data-theme-pick="${path}"]`)) {
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
        el.value = el.hasAttribute('data-theme-pick') ? hexColorOf(preview) : value;
      }
    }
    const swatch = container.querySelector<HTMLElement>(`[data-theme-swatch="${path}"] .wp-theme-chip`);
    if (swatch) swatch.style.background = preview;
    for (const row of container.querySelectorAll<HTMLElement>(`[data-theme="${path}"]`)) {
      row.closest('.wp-css-row')?.classList.toggle('is-set', value !== '');
    }
  }

  /** 读画布上该节点的计算值，用于"继承自父级 / 默认值"提示 */
  private computedStyleOf(nodeId: string, prop: string): string {    const el = this.canvas.querySelector<HTMLElement>(`[data-wp-id="${nodeId}"]`);
    if (!el) return '';
    const value = getComputedStyle(el).getPropertyValue(prop).trim();
    return value;
  }

  /** 写一条内联样式（可撤销）；`null` / 空串 = 删除该属性 */
  /** 当前页 / 全局样式集里该节点某属性值；没有则退回内联声明（老工程） */
  private cssValueOf(node: ElementNode, prop: string): string {
    const page = this.page();
    return (
      ruleValueOf(page.styles, this.project.globalStyles, node.id, prop) ?? node.inlineStyle?.[prop] ?? ''
    );
  }

  /** 写一条声明：默认进本页样式集 `.wp-n-<id>`，可撤销（同属性连续输入合并） */
  private commitCssValue(nodeId: string, prop: string, value: string | null, options: CommitOptions = {}): void {
    const page = this.page();
    const selector = nodeSelectorOf(nodeId);
    const next = setDecl(page.styles, selector, prop, value === null || value.trim() === '' ? null : value.trim());
    this.commitStyles('编辑样式规则', { page: next }, {
      mergeKey: options.mergeKey ?? `css:${nodeId}:${prop}`,
      ...options
    });
    // 老工程的内联声明同步清掉，避免"删了规则还在"的错觉；新写入不再产生内联
    if (value === null || value.trim() === '') this.dropInlineDecl(nodeId, prop);
  }

  /** 只改内存与画布（输入时的预览），不记撤销 */
  private previewCssValue(nodeId: string, prop: string, value: string | null): void {
    const page = this.page();
    page.styles = setDecl(page.styles, nodeSelectorOf(nodeId), prop, value === null || value.trim() === '' ? null : value.trim());
    this.renderCanvas();
    this.persist();
    this.refreshSpots('style');
  }

  /** 清掉老工程里同一个属性的内联声明（不记撤销，随规则一起被撤销覆盖） */
  private dropInlineDecl(nodeId: string, prop: string): void {
    const live = this.nodeOf(nodeId);
    if (!live || live.kind !== 'element' || !live.inlineStyle?.[prop]) return;
    const style = { ...live.inlineStyle };
    delete style[prop];
    live.inlineStyle = Object.keys(style).length ? style : undefined;
  }

  /** 提交样式集改动（页面 / 全局），走 `styles` patch，可撤销、可合并 */
  private commitStyles(
    label: string,
    next: { page?: StyleRule[]; global?: StyleRule[] },
    options: CommitOptions = {}
  ): void {
    const page = this.page();
    const before = { page: page.styles ?? [], global: this.project.globalStyles ?? [] };
    this.commit(
      label,
      [
        {
          op: 'styles',
          path: [],
          stylesBefore: before,
          stylesAfter: {
            page: next.page ?? before.page,
            global: next.global ?? before.global
          }
        }
      ],
      false,
      options
    );
  }

  /** 类名段：模板与绑定都在 ui/inspector-sections/classes.ts，这里只交数据与写回 */
  private classPanelHtml(node: ElementNode): string {
    return classesHtml(this.classesHost(node));
  }

  private bindClassPanel(node: ElementNode): void {
    bindClasses(this.inspector, this.classesHost(node));
  }

  private classesHost(node: ElementNode): ClassesHost {
    return {
      t: (path, params) => this.t(path, params),
      node,
      restricted: this.runtimeMode === 'restricted',
      isPageRoot: node.id === this.page().root.id,
      applyClasses: (nodeId, tokens) =>
        this.updateNode(nodeId, (clone) => {
          clone.classList = tokens;
        }),
      toast: (message) => this.toast(message)
    };
  }

  /** CSS 段：模板与绑定都在 ui/inspector-sections/css.ts，这里只交数据与写回 */
  private cssPanelHtml(node: ElementNode): string {
    const page = this.page();
    const ruleDecls = nodeRuleDeclMap(page.styles, this.project.globalStyles).get(node.id) ?? [];
    const merged: Record<string, string> = {};
    for (const chunk of ruleDecls) {
      const index = chunk.indexOf(':');
      if (index > 0) merged[chunk.slice(0, index).trim()] = chunk.slice(index + 1).replace(/;\s*$/, '').trim();
    }
    for (const [prop, value] of Object.entries(node.inlineStyle ?? {})) if (!(prop in merged)) merged[prop] = value;
    return cssPanelHtml(this.cssHost(node), Object.keys(merged));
  }

  /** CSS 段端口：控件本体与交互向样式控件注册表要，视图不认识 EditorApp */
  private cssHost(node: ElementNode): CssHost {
    return {
      t: (path, params) => this.t(path, params),
      node,
      valueOf: (prop) => this.cssValueOf(node, prop),
      computedOf: (prop) => this.computedStyleOf(node.id, prop),
      parentComputedOf: (prop) => {
        const parent = this.parentOf(node.id);
        return parent ? this.computedStyleOf(parent.id, prop) : '';
      },
      controlBody: (field, ask) => {
        const control = this.styleControls.forField(field);
        return {
          id: control.id,
          html: control.render({
            editor: this,
            field,
            nodeId: node.id,
            value: ask.value,
            set: ask.set,
            placeholder: ask.placeholder,
            ...ask.hooks
          })
        };
      },
      controlBind: (row, field, ask) => {
        const control = this.styleControls.forField(field);
        if (!control.bind) return false;
        control.bind(row, {
          editor: this,
          field,
          nodeId: node.id,
          value: ask.value,
          set: ask.set,
          placeholder: ask.placeholder,
          ...ask.hooks
        });
        return true;
      },
      commit: (prop, value, options) => this.commitCssValue(node.id, prop, value, options),
      preview: (prop, value) => this.previewCssValue(node.id, prop, value),
      rerender: () => this.renderInspector(),
      toast: (message) => this.toast(message)
    };
  }

  /** 属性段：分组 trait 表 + 其他属性，模板与绑定都在 ui/inspector-sections/attrs.ts */
  private attrsPanelHtml(node: ElementNode): string {
    return attrsHtml(this.attrsHost(node));
  }

  private bindAttrsPanel(node: ElementNode): void {
    bindAttrs(this.inspector, this.attrsHost(node));
  }

  private attrsHost(node: ElementNode): AttrsHost {
    return createAttrsHost(
      {
        update: (nodeId, mutate, keepInspector) => this.updateNode(nodeId, mutate, keepInspector),
        toast: (message) => this.toast(message),
        rerender: () => this.renderInspector()
      },
      node,
      (path, params) => this.t(path, params)
    );
  }

  /** 文字段：唯一文本子节点的就地编辑 */
  private textPanelHtml(node: ElementNode): string {
    return textHtml(this.textHost(node));
  }

  private textHost(node: ElementNode): TextHost {
    return {
      t: (path, params) => this.t(path, params),
      node,
      previewText: (nodeId, textId, value) => this.previewTextNode(nodeId, textId, value),
      commitText: (nodeId, textId, value) => this.commitTextNode(nodeId, textId, value)
    };
  }

  /** 输入中的实时预览：改内存 + 只重绘画布，不记撤销 */
  private previewTextNode(nodeId: string, textId: string, value: string): void {
    const live = this.nodeOf(nodeId);
    if (!live || live.kind !== 'element' || !live.children) return;
    const child = live.children.find((item) => item.id === textId);
    if (child && child.kind === 'text') child.text = value;
    this.renderCanvas();
    this.persist();
  }

  private commitTextNode(nodeId: string, textId: string, value: string): void {
    this.updateNode(
      nodeId,
      (clone) => {
        const child = clone.children?.find((item) => item.id === textId);
        if (child && child.kind === 'text') child.text = value;
      },
      true
    );
  }

  /**
   * 画布上能不能就地改字：只有「恰好一个文本子节点」的节点才行。
   * 含 `<br>` 或嵌套标签的（Tailwind 片段的标题就是这样）提示去右侧面板——
   * 文本模型只有一个字符串，硬拆会丢结构。
   */
  private inlineTextTarget(nodeId: string): { textId: string; text: string } | null {
    if (!this.mode.canWrite()) return null;
    const node = this.nodeOf(nodeId);
    if (!node || node.kind !== 'element') return null;
    if (node.locked) {
      this.toast('该图层已锁定，先在右侧「图层」里解锁');
      return null;
    }
    const child = soleTextChild(node);
    if (!child) {
      this.toast('这个节点不是纯文字（含标签或结构），在右侧「文字」面板里改');
      return null;
    }
    return child ? { textId: child.id, text: child.text } : null;
  }

  /** 检查器页签栏：页面设置与元素设置分开，避免选中元素后看不到样式面板 */
  /** 粘贴通道的交互失效提示（§5.11）：常驻到节点上，直到用户手动关掉 */
  private deinteractedNoticeHtml(node: ElementNode): string {
    const lost = node.deinteracted!;
    const parts = [
      lost.scripts > 0 ? this.t('粘贴时剥离了 {count} 个脚本', { count: lost.scripts }) : '',
      lost.buttons > 0 ? this.t('{count} 个按钮的交互被去掉', { count: lost.buttons }) : ''
    ].filter(Boolean);
    return `<div class="wp-notice wp-notice--warn" role="status">
      <strong>${this.t('原有交互已失效')}</strong>
      <span>${escapeHtml(parts.join('，'))}${this.t('；需要交互请用内置片段重新拼，静态导出只保留样式与链接。')}</span>
      <div class="wp-notice-actions">
        <button class="wp-btn wp-btn--sm" type="button" data-deinteracted-snippet="carousel">${this.t('插入轮播')}</button>
        <button class="wp-btn wp-btn--sm" type="button" data-deinteracted-snippet="mobile-drawer">${this.t('插入移动端抽屉')}</button>
        <button class="wp-btn wp-btn--sm wp-btn--ghost" type="button" data-deinteracted-dismiss>${this.t('知道了')}</button>
      </div>
    </div>`;
  }

  private inspectorTabsHtml(hasElement: boolean): string {
    return inspectorTabsHtml({
      t: (path, params) => this.t(path, params),
      activeTab: this.inspectorTab,
      hasElement,
      showPage: false,
      showTheme: false,
      pluginTabs: this.slots.tabItems().map((item) => ({
        id: item.id,
        label: item.tab!.label,
        title: item.tab!.title ?? item.tab!.label,
        needsSelection: Boolean(item.tab!.needsSelection)
      }))
    });
  }

  private bindInspectorTabs(hasElement: boolean): void {
    for (const button of this.inspector.querySelectorAll<HTMLButtonElement>('[data-insp-tab]')) {
      button.addEventListener('click', () => {
        const next = button.dataset.inspTab ?? '';
        if ((next === 'element' || next === 'props') && !hasElement) return;
        const pluginTab = this.slots.tabItems().find((item) => `plugin:${item.id}` === next);
        if (next !== 'theme' && next !== 'element' && next !== 'props' && !pluginTab) return;
        if (pluginTab?.tab?.needsSelection && !hasElement) return;
        if (this.inspectorTab === next) return;
        this.inspectorTab = next;
        this.inspectorTabManual = true;
        this.renderInspector();
      });
    }
  }

  private renderInspector(): void {
    this.unmountSlot('inspector-tab');
    const picked = this.selectedId ? this.nodeOf(this.selectedId) : null;
    const element = picked && picked.kind === 'element' ? picked : null;
    // 选中对象变了才自动切页签；用户手动选过页签后，重绘不会把人弹回元素页
    if (this.selectedId !== this.lastInspectedId) {
      if (!this.inspectorTabManual) this.inspectorTab = 'element';
      else if ((this.inspectorTab === 'element' || this.inspectorTab === 'props') && !this.selectedId) this.inspectorTab = 'element';
      this.lastInspectedId = this.selectedId;
    }

    const t = (path: string, params?: Record<string, string | number>) => this.t(path, params);
    const elementTag = element ? element.tag : null;
    const tabs = this.inspectorTabsHtml(Boolean(element));

    // 插件页签优先：它自己决定渲染什么，app 只负责外壳与页签按钮
    const pluginTab = this.slots.tabItems().find((item) => `plugin:${item.id}` === this.inspectorTab);
    if (pluginTab?.tab) {
      if (pluginTab.tab.needsSelection && !element) {
        this.inspectorTab = 'element';
      } else {
        this.inspector.innerHTML = pluginInspectorHtml({
          t,
          label: pluginTab.tab.label,
          elementTag,
          tabs,
          slotItemHtml: `<span class="wp-slot-item" data-slot-item="${escapeAttr(pluginTab.id)}" style="display:contents">${pluginTab.tab.body(
            this.slotContext('inspector-tab')
          )}</span>`
        });
        this.bindInspectorTabs(Boolean(element));
        this.mountSlot('inspector-tab', this.inspector.querySelector<HTMLElement>('#wp-insp-plugin-body'));
        return;
      }
    }

    if (!element) {
      this.inspectorTab = 'element';
      this.inspector.innerHTML = emptyInspectorHtml({ t, tabs });
      this.bindInspectorTabs(false);
      return;
    }

    const node = element;

    // 属性页签：只写 HTML 标签属性，与「元素设置」的样式面板互不越界
    if (this.inspectorTab === 'props') {
      this.inspector.innerHTML = elementPropsInspectorHtml({
        t,
        node,
        sourceFragmentName: node.sourceFragmentId ? getFragment(node.sourceFragmentId)?.name ?? node.sourceFragmentId : null,
        tabs,
        attrsPanel: this.attrsPanelHtml(node)
      });
      this.bindInspectorTabs(true);
      this.bindAttrsPanel(node);
      return;
    }

    const fragment = node.fragment ? getFragment(node.fragment.id) : null;
    this.inspector.innerHTML = elementInspectorHtml({
      t,
      node,
      fragment: fragment ? { params: fragment.params, slots: fragment.slots } : null,
      sourceFragmentName: node.sourceFragmentId ? getFragment(node.sourceFragmentId)?.name ?? node.sourceFragmentId : null,
      asset: node.assetId ? this.project.assets[node.assetId] ?? null : null,
      features: { saveFragment: Boolean(this.config.features.saveFragment) },
      breakpoints: this.deviceTable.breakpoints().map((bp) => ({ ...bp, label: bp.label || bp.id })),
      classHiddenBpIds: classHiddenBps(node, this.deviceTable.getAll()).map((bp) => bp),
      breakpointLabel: (bp) => this.breakpointLabel(bp),
      imageReplaceable: Boolean(this.resolveImageTarget(node.id)),
      deinteractedNotice: node.deinteracted ? this.deinteractedNoticeHtml(node) : '',
      tabs,
      classPanel: this.classPanelHtml(node),
      cssPanel: this.cssPanelHtml(node),
      textPanel: this.textPanelHtml(node)
    });

    this.bindInspectorTabs(true);
    this.bindInspector(node, fragment);
  }

  private bindSitePanel(container: HTMLElement): void {
    container.querySelector<HTMLElement>('[data-open-site-theme]')?.addEventListener('click', () => this.siteThemeDrawer().open());
    const write = (): void => {
      const nameField = container.querySelector<HTMLInputElement>('[data-site-field="name"]');
      const descriptionField = container.querySelector<HTMLTextAreaElement>('[data-site-field="description"]');
      const langField = container.querySelector<HTMLSelectElement>('[data-site-field="lang"]');
      if (!nameField || !descriptionField || !langField) return;
      const before = { name: this.project.name, site: structuredClone(this.project.site) };
      this.project.name = nameField.value.trim() || this.t('未命名站点');
      const site: SiteMeta = {
        ...(this.project.site ?? {}),
        description: descriptionField.value.trim(),
        lang: langField.value
      };
      this.project.site = site;
      this.history.record({
        kind: 'site',
        before,
        after: { name: this.project.name, site: structuredClone(site) }
      });
      this.runEffects(this.t('保存站点信息'), this.selectedPageId, 0, 'full', false);
      const topName = this.root.querySelector<HTMLInputElement>('#wp-project-name');
      if (topName) topName.value = this.project.name;
      this.toast(this.t('站点信息已更新'));
    };
    for (const field of container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      '[data-site-field]'
    )) {
      field.addEventListener('change', write);
    }
  }

  private bindStyleSet(container: HTMLElement, scope: 'page' | 'global', afterCommit?: () => void): void {
    // ---- 样式集：改选择器 / 改声明 / 删规则 / 新增，作用域由所在面板决定 ----
    const listOf = (): StyleRule[] =>
      scope === 'global' ? [...(this.project.globalStyles ?? [])] : [...(this.page().styles ?? [])];
    const writeList = (list: StyleRule[]) => {
      this.commitStyles(this.t('编辑样式集'), scope === 'global' ? { global: list } : { page: list });
      afterCommit?.();
    };

    for (const row of container.querySelectorAll<HTMLElement>('.wp-rule')) {
      const ruleId = row.dataset.ruleId ?? '';
      const selectorInput = row.querySelector<HTMLInputElement>('[data-rule-selector]');
      const declsArea = row.querySelector<HTMLTextAreaElement>('[data-rule-decls]');
      selectorInput?.addEventListener('change', () => {
        const next = selectorInput.value.trim();
        if (!isValidSelector(next)) {
          this.toast('选择器不合法：只允许常规选择器字符，不能含 {} ; < > 或 @ 规则');
          selectorInput.value = listOf().find((rule) => rule.id === ruleId)?.selector ?? '';
          return;
        }
        const clash = listOf().some((rule) => rule.id !== ruleId && rule.selector.trim() === next);
        if (clash) {
          this.toast('同作用域里已有同名选择器，先改或删那条');
          return;
        }
        writeList(listOf().map((rule) => (rule.id === ruleId ? { ...rule, selector: next, id: ruleIdOf(next) } : rule)));
      });
      declsArea?.addEventListener('change', () => {
        let decls: Record<string, string>;
        try {
          decls = parseDecls(declsArea.value);
        } catch (error) {
          this.toast(error instanceof Error ? error.message : String(error));
          return;
        }
        const list = listOf().map((rule) => (rule.id === ruleId ? { ...rule, decls } : rule));
        if (!Object.keys(decls).length) {
          writeList(listOf().filter((rule) => rule.id !== ruleId));
          return;
        }
        writeList(list);
      });
      row.querySelector('[data-rule-del]')?.addEventListener('click', () => {
        writeList(listOf().filter((rule) => rule.id !== ruleId));
      });
    }

    container.querySelector('#wp-rule-add')?.addEventListener('click', () => {
      const selectorInput = container.querySelector<HTMLInputElement>('#wp-rule-selector');
      const declsArea = container.querySelector<HTMLTextAreaElement>('#wp-rule-decls');
      if (!selectorInput || !declsArea) return;
      const selector = selectorInput.value.trim();
      if (!isValidSelector(selector)) {
        this.toast('选择器不合法：只允许常规选择器字符，不能含 {} ; < > 或 @ 规则');
        return;
      }
      let decls: Record<string, string>;
      try {
        decls = parseDecls(declsArea.value);
      } catch (error) {
        this.toast(error instanceof Error ? error.message : String(error));
        return;
      }
      if (!Object.keys(decls).length) {
        this.toast('至少写一条声明，例如 color: #0f766e;');
        return;
      }
      // 同选择器覆盖：先剔掉旧的，再追加新规则
      const base = listOf().filter((rule) => rule.selector.trim() !== selector);
      const rule: StyleRule = { id: ruleIdOf(selector), selector, decls };
      writeList([...base, rule]);
      this.toast(this.t('已添加到{scope}样式集', { scope: scope === 'global' ? this.t('全局') : this.t('本页') }));
    });
  }

  /** 样式（CSS 原生属性）/ 文本内容两块面板的交互（属性段已独立成页签，见 `bindAttrsPanel`） */
  private bindStyleEditor(node: ElementNode): void {
    // 图层：改名（可撤销且合并连续输入）、锁定、可见性
    const layerName = this.inspector.querySelector<HTMLInputElement>('#wp-layer-name');
    layerName?.addEventListener('change', () => {
      const value = layerName.value.trim();
      this.updateNode(
        node.id,
        (clone) => {
          if (value) clone.name = value;
          else delete clone.name;
        },
        true,
        { mergeKey: `layer:name:${node.id}` }
      );
    });
    const lockedInput = this.inspector.querySelector<HTMLInputElement>('#wp-layer-locked');
    lockedInput?.addEventListener('change', () => {
      const locked = lockedInput.checked;
      this.updateNode(node.id, (clone) => {
        if (locked) clone.locked = true;
        else delete clone.locked;
      });
      this.refreshSpots('update');
    });
    const visibleInput = this.inspector.querySelector<HTMLInputElement>('#wp-layer-visible');
    visibleInput?.addEventListener('change', () => {
      const visible = visibleInput.checked;
      this.updateNode(node.id, (clone) => {
        if (visible) delete clone.visible;
        else clone.visible = false;
      });
      this.refreshSpots('update');
    });

    bindCssPanel(this.inspector, this.cssHost(node));

    bindText(this.inspector, this.textHost(node));
  }

  private bindInspector(node: ElementNode, fragment: ReturnType<typeof getFragment>): void {
    this.bindStyleEditor(node);
    this.bindClassPanel(node);
    // 断点隐藏：勾选即写入 node.hidden（走 updateNode，可撤销）
    for (const input of this.inspector.querySelectorAll<HTMLInputElement>('[data-hidden]')) {
      const breakpoint = input.dataset.hidden as Breakpoint;
      input.addEventListener('change', () => {
        this.updateNode(
          node.id,
          (clone) => {
            const next = new Set(clone.hidden ?? []);
            if (input.checked) next.add(breakpoint);
            else next.delete(breakpoint);
            const ordered = this.deviceTable.getAll()
          .map((device) => device.id)
          .filter((bp) => next.has(bp));
            if (ordered.length > 0) clone.hidden = ordered;
            else delete clone.hidden;
          },
          true
        );
      });
    }
    for (const input of this.inspector.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-prop]')) {
      const key = input.dataset.prop!;
      const spec = fragment?.params.find((param) => param.key === key);
      const readValue = (): PropValue => {
        if (spec?.type === 'number') return Number(input.value);
        if (spec?.type === 'boolean') return (input as HTMLInputElement).checked;
        if (spec?.type === 'richText') return { html: input.value };
        return input.value;
      };
      // 键入即预览：直接改当前节点并重绘画布，不逐键入撤销栈
      input.addEventListener('input', () => {
        const live = this.nodeOf(node.id);
        if (!live || live.kind !== 'element') return;
        live.props = { ...(live.props ?? {}), [key]: readValue() };
        this.renderCanvas();
        this.persist();
      });
      input.addEventListener('change', () => {
        const value = readValue();
        this.updateNode(node.id, (clone) => {
          clone.props = { ...(clone.props ?? {}), [key]: value };
        });
      });
    }

    for (const field of this.inspector.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-anim]')) {
      field.addEventListener('change', () => {
        const key = field.dataset.anim!;
        if (key === 'preset') {
          const preset = field.value as AnimSpec['preset'] | '';
          this.updateNode(node.id, (clone) => {
            clone.anim = preset ? { ...(clone.anim ?? defaultAnim()), preset } : null;
          });
          return;
        }
        this.updateNode(node.id, (clone) => {
          if (!clone.anim) return;
          const anim = { ...clone.anim };
          if (key === 'trigger') anim.trigger = field.value as AnimSpec['trigger'];
          else if (key === 'easing') anim.easing = field.value as AnimSpec['easing'];
          else if (key === 'once') anim.once = (field as HTMLInputElement).checked;
          else if (key === 'delayMs') anim.delayMs = Math.min(2000, Math.max(0, Math.round(Number(field.value) / 50) * 50));
          else if (key === 'durationMs') anim.durationMs = Math.min(1200, Math.max(200, Math.round(Number(field.value) / 50) * 50));
          clone.anim = anim;
        });
      });
    }

    for (const select of this.inspector.querySelectorAll<HTMLSelectElement>('[data-intent]')) {      select.addEventListener('change', () => {
        const key = select.dataset.intent as keyof StyleIntent;
        const value = select.value as SpacingToken;
        this.updateNode(node.id, (clone) => {
          const intent = { ...(clone.intent ?? {}) } as Record<string, unknown>;
          if (value) intent[key] = value;
          else delete intent[key];
          clone.intent = intent as StyleIntent;
        });
      });
    }

    for (const input of this.inspector.querySelectorAll<HTMLInputElement>('[data-intent-color]')) {
      input.addEventListener('change', () => {
        const key = input.dataset.intentColor;
        this.updateNode(node.id, (clone) => {
          const intent = { ...(clone.intent ?? {}) };
          if (key === 'background') intent.background = { type: 'color', value: input.value };
          else intent.textColor = input.value;
          clone.intent = intent;
        });
      });
    }

    for (const swatch of this.inspector.querySelectorAll<HTMLElement>('[data-swatch]')) {
      swatch.addEventListener('click', () => {
        this.updateNode(node.id, (clone) => {
          clone.intent = { ...(clone.intent ?? {}), textColor: swatch.dataset.swatch! };
        });
      });
    }

    for (const btn of this.inspector.querySelectorAll<HTMLElement>('[data-deinteracted-snippet]')) {
      btn.addEventListener('click', () => {
        this.insertFragment(btn.dataset.deinteractedSnippet!, node.id, undefined);
      });
    }
    this.inspector.querySelector('[data-deinteracted-dismiss]')?.addEventListener('click', () => {
      this.updateNode(node.id, (clone) => {
        delete clone.deinteracted;
      });
    });

    this.inspector.querySelector('[data-action="replace-image"]')?.addEventListener('click', () => {
      this.openImageReplaceDialog(node.id);
    });
    this.inspector.querySelector('[data-action="save-fragment"]')?.addEventListener('click', () => {
      this.openSaveFragmentDialog(node.id);
    });

    const altInput = this.inspector.querySelector<HTMLInputElement>('#wp-alt');
    if (node.tag === 'img' || this.resolveImageTarget(node.id)) {
      bindImageSection(this.inspector, {
        node,
        asset: node.assetId ? this.project.assets[node.assetId] ?? null : null,
        patchAsset: (id, patch) => {
          if (!this.Assets.update(id, patch)) return;
          this.persist();
          this.renderRail();
        },
        setSrc: (src) => this.setImageSrc(node.id, src, altInput?.value ?? ''),
        setAlt: (alt) =>
          this.updateNode(node.id, (clone) => {
            if (alt) clone.attrs.alt = alt;
            else delete clone.attrs.alt;
          }),
        markDecorative: () =>
          this.updateNode(node.id, (clone) => {
            clone.attrs.alt = '';
            clone.attrs.role = 'presentation';
          }),
        pick: () => this.openImageReplaceDialog(node.id),
        rerender: () => this.render()
      });
    }
  }

  private duplicateNode(nodeId: string): void {
    const location = this.locationOf(nodeId);
    const source = findNode(this.page().root, nodeId);
    if (!location || !source) return;
    if (!this.componentTable.can(source, 'copyable')) {
      this.toast('这个组件类型不允许复制');
      return;
    }
    const parentPath = this.pathOf(location.parentId);
    if (!parentPath) return;
    const copy = cloneSubtree(source);
    this.commit('复制节点', [
      { op: 'insert', path: parentPath, slot: location.slot, index: location.index + 1, after: copy }
    ]);
    this.selectedId = copy.id;
    this.render();
  }

  private nudge(nodeId: string, delta: number): void {
    const location = this.locationOf(nodeId);
    const list = this.siblingsOf(nodeId);
    if (!location || !list) return;
    const next = location.index + delta;
    if (next < 0 || next >= list.length) return;
    const parentPath = this.pathOf(location.parentId);
    if (!parentPath) return;
    this.commit('调整顺序', [
      {
        op: 'move',
        path: parentPath,
        slot: location.slot,
        fromSlot: location.slot,
        before: { parentId: location.parentId, index: location.index },
        after: { parentId: location.parentId, index: next }
      }
    ]);
  }

  private parentOf(nodeId: string): ElementNode | null {
    const visit = (node: Node): ElementNode | null => {
      if (node.kind === 'text') return null;
      if ((node.children ?? []).some((child) => child.id === nodeId)) return node;
      for (const child of node.children ?? []) {
        const hit = visit(child);
        if (hit) return hit;
      }
      for (const list of Object.values(node.slots ?? {})) {
        if (list.some((child) => child.id === nodeId)) return node;
        for (const child of list) {
          const hit = visit(child);
          if (hit) return hit;
        }
      }
      return null;
    };
    return visit(this.page().root);
  }

  private siblingsOf(nodeId: string): Node[] | null {
    const parent = this.parentOf(nodeId);
    if (!parent) return null;
    if ((parent.children ?? []).some((child) => child.id === nodeId)) return parent.children;
    for (const list of Object.values(parent.slots ?? {})) {
      if (list.some((child) => child.id === nodeId)) return list;
    }
    return null;
  }

  // ---------- 导出 ----------

  private buildExport(geometryDrift?: { nodeId: string; viewport: number; deltaPx: number }[]) {
    // 不能直接用画布快照：画布只渲染当前页，其它页的类名会漏进 utilities.css
    const restricted = this.runtimeMode === 'restricted';
    const allClasses: string[] = [];
    if (!restricted) for (const page of this.project.pages) allClasses.push(...collectClassNames(page.root));
    const utilitiesCss = restricted ? '' : generateUtilityCss(allClasses);
    const usedFragments = new Set<string>();
    let usesMotion = false;
    const visit = (node: Node) => {
      if (node.kind === 'text') return;
      if (node.fragment) usedFragments.add(node.fragment.id);
      else if (node.sourceFragmentId) usedFragments.add(node.sourceFragmentId);
      if (node.anim) usesMotion = true;
      for (const child of node.children ?? []) visit(child);
      for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
    };
    for (const page of this.project.pages) visit(page.root);

    const fragmentScripts: Record<string, string> = {};
    for (const id of usedFragments) {
      const fragment = getFragment(id);
      if (fragment?.scriptJs) fragmentScripts[id] = fragment.scriptJs;
    }

    return exportProject(this.project, fragmentIds(), {
      utilitiesCss,
      runtimeMode: this.runtimeMode === 'restricted' ? 'restricted' : 'normal',
      baseCss: buildBaseCss(this.project.theme),
      fragmentsCss: fragmentsCss(),
      fragmentScripts,
      motionJs: usesMotion ? MOTION_JS : '',
      geometryDrift,
      generators: this.generators,
      blobOfAsset: (asset) => this.assetBytes.get(asset.id) ?? null
    });
  }

  /** 逐页测量：临时把画布切到目标页，测完还原，保证每页都有画布侧基准 */
  private async measureAllPages(): Promise<{ entries: FingerprintEntry[]; skipped: string | null }> {
    const previousPageId = this.selectedPageId;
    const entries: FingerprintEntry[] = [];
    let skipped: string | null = null;
    try {
      for (const page of this.project.pages) {
        if (page.id !== this.selectedPageId) {
          this.selectedPageId = page.id;
          this.renderCanvas();
        }
        const result = await collectFingerprint({
          project: this.project,
          canvas: this.canvas,
          baseCss: buildBaseCss(this.project.theme),
          // 指纹在 iframe 里算几何，用导出模式的真媒体查询，不能用量按预览档翻译的画布版
          utilitiesCss: generateUtilityCss(collectClassNames(page.root), 'export'),
          fragmentsCss: fragmentsCss(),
          pageId: page.id,
          // 测量文档里的图必须真能加载：srcdoc 取不到 `assets/<文件>`，只能用 object URL
          resolveAssetSrc: (asset) => this.assetSrcById(asset.id),
          // 画布的工具类按 `data-wp-bp` 档位切换，量哪一档就得把档位也切过去
          breakpointOf: (width) => this.deviceTable.byViewport(width)?.id ?? null,
          // 导出媒体阈值就是各档宽度；档宽改过时写死的 768 不在 md 区间，必然差一整列
          viewports: this.deviceTable.breakpoints().map((device) => device.width).filter((width) => width > 0)
        });
        entries.push(...result.entries);
        if (result.skipped) skipped = result.skipped;
      }
    } finally {
      if (this.selectedPageId !== previousPageId) {
        this.selectedPageId = previousPageId;
        this.renderCanvas();
      }
    }
    return { entries, skipped };
  }

  /** 粘贴期告警记账（§6.1）：去重后并入工程，导出时进 report.json 与校验抽屉 */
  private recordPasteWarnings(warnings: { code: PasteWarning['code']; detail: string; assetId?: string }[]): void {
    if (!warnings.length) return;
    const existing = this.project.pasteWarnings ?? [];
    const seen = new Set(existing.map((item) => `${item.code}|${item.detail}`));
    const at = new Date().toISOString();
    const added = warnings
      .filter((item) => {
        const key = `${item.code}|${item.detail}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((item) => ({ ...item, at }));
    if (!added.length) return;
    this.project.pasteWarnings = [...existing, ...added];
    this.persist();
  }

  /**
   * 外链图本地化：导出前把 `http(s)://` 的图片抓成 assets 字节，
   * 让导出的站点离线也能显示。失败的保留原 URL（导出会给 W-EXT-SRC 提醒）。
   */
  private async localizeExternalImages(): Promise<{ localized: number; skipped: { src: string; reason: string }[] }> {
    const targets = collectExternalImages(this.project);
    if (!targets.length || this.localizing) return { localized: 0, skipped: [] };
    this.localizing = true;
    try {
      const unique = [...new Set(targets.map((target) => target.src))];
      const limited = unique.slice(0, MAX_LOCALIZE_IMAGES);
      const over = unique.slice(MAX_LOCALIZE_IMAGES);
      const patches: Patch[] = [];
      const skipped: { src: string; reason: string }[] = [];
      if (limited.length > 0) this.toast(this.t('本地化外链图片…共 {count} 张', { count: limited.length }));
      for (const [index, src] of limited.entries()) {
        const outcome = await fetchExternalImage(src, index);
        if (!outcome.ok) {
          skipped.push({ src, reason: outcome.reason });
          continue;
        }
        const { meta, blob } = outcome.asset;
        // 粘贴进来的图自带 alt 就是作者写的描述：直接认下来，别让 E-ALT 再拦一次
        const authored = authoredAlt(this.project, targets.filter((item) => item.src === src));
        if (authored) Object.assign(meta, { alt: authored, altStatus: 'confirmed' as const });
        this.project.assets[meta.id] = meta;
        this.assetBytes.set(meta.id, new Uint8Array(await blob.arrayBuffer()));
        for (const target of targets.filter((item) => item.src === src)) {
          const page = this.project.pages.find((item) => item.id === target.pageId);
          const node = page ? findNode(page.root, target.nodeId) : null;
          if (!node || node.kind !== 'element') continue;
          const clone = structuredClone(node);
          // 资产上已经有手写 alt 时，粘贴带的 alt 只记 W-ALT-CONFLICT（资产 alt 是真源）
          const inheritedAlt = (node.attrs['alt'] ?? '').trim();
          if (inheritedAlt && !authored && meta.alt.trim() && inheritedAlt !== meta.alt.trim()) {
            this.recordPasteWarnings([
              {
                code: 'W-ALT-CONFLICT',
                detail: `${meta.fileName} 已有 alt「${meta.alt}」≠ 粘贴带 alt「${inheritedAlt}」`,
                assetId: meta.id
              }
            ]);
          }
          clone.assetId = meta.id;
          delete clone.attrs.src;
          patches.push({ op: 'replace', path: target.path, after: clone });
        }
      }
      for (const src of over) skipped.push({ src, reason: `超过单次上限 ${MAX_LOCALIZE_IMAGES} 张` });
      // 抓图是导出时的副作用，不该占一步撤销：静默提交
    if (patches.length > 0) this.withSilent(() => this.commit('本地化外链图片', patches));
      if (skipped.length > 0) {
        this.project.externalSkips = {
          ...(this.project.externalSkips ?? {}),
          ...Object.fromEntries(skipped.map((item) => [item.src, item.reason]))
        };
        this.persist();
      }
      return { localized: patches.length, skipped };
    } finally {
      this.localizing = false;
    }
  }

  private async exportSite(): Promise<void> {
    // 导出的 zip 要打真字节：确认 IndexedDB 里的图都回到内存（刷新后第一次导出常在这里）
    await this.Assets.hydrate();
    if (this.runtimeMode === 'restricted') {
      const proceed = await this.confirmRestrictedExport();
      if (!proceed) return;
    }
    this.changes.flush();
    this.toast('校验几何一致性…');
    const localized = await this.localizeExternalImages();
    if (localized.skipped.length > 0) {
      this.toast(this.t('外链图片 {count} 张未能本地化，保留原 URL', { count: localized.skipped.length }));
    }
    const fingerprint = await this.measureAllPages();
    const drift = fingerprint.entries
      .filter((entry) => entry.status === 'drift')
      .map((entry) => ({ nodeId: entry.nodeId, viewport: entry.viewport, deltaPx: entry.deltaPx }));

    const exported = this.buildExport(drift);
    const blockers = exported.report.validations.filter((item) => item.severity === 'Blocker');
    if (exported.blocked) {
      this.drawer(
        '导出被阻断',
        blockers.map((item) => ({ title: item.code, body: item.message, tone: 'error' }))
      );
      return;
    }
    const warnings = exported.report.validations.filter((item) => item.severity !== 'Blocker');
    if (warnings.length) {
      this.drawer(
        '导出完成（含提醒）',
        warnings.map((item) => ({ title: item.code, body: item.message, tone: 'warn' }))
      );
    }
    const bytes = zipExport(exported);
    downloadBlob(new Blob([toArrayBuffer(bytes)], { type: 'application/zip' }), 'site.zip');
    this.toast(this.t('已导出 site.zip · {count} 个文件', { count: exported.files.length }));
  }

  private async runFingerprint(): Promise<void> {
    this.toast('测量中…');
    const result = await this.measureAllPages();
    const entries = result.entries;
    if (!entries.length) {
      this.drawer('几何指纹', [{ title: '跳过', body: result.skipped ?? '当前环境无法测量', tone: 'warn' }]);
      return;
    }
    const match = entries.filter((entry) => entry.status === 'match').length;
    const near = entries.filter((entry) => entry.status === 'near').length;
    const drift = entries.filter((entry) => entry.status === 'drift').length;
    const ratio = Math.round((match / entries.length) * 100);
    this.drawer('几何指纹', [
      {
        title: `≤1px 占比 ${ratio}%`,
        body: `匹配 ${match} · 轻微 ${near} · 漂移 ${drift}（${this.project.pages.length} 页共 ${entries.length} 个测量点）`,
        tone: ratio >= 95 ? undefined : 'warn'
      },
      ...driftRows(entries.filter((entry) => entry.status === 'drift'))
    ]);
  }

  // ---------- 文案 ----------

  /** 取界面文案：`this.t('tabs.page')`、`this.t('section.cssCount', { count: 3 })` */
  t(path: string, params?: Record<string, string | number>): string {
    return this.i18n.t(path, params);
  }

  /** 切语言：顶栏按钮、状态、页签、检查器、片段库一起重绘；`html lang` 也跟上 */
  setLocale(locale: string): void {
    if (!locale || locale === this.i18n.getLocale()) return;
    this.i18n.setLocale(locale);
    document.documentElement.lang = locale;
    this.header.relabel();
    this.setStatus(this.t('header.saved'));
    this.render();
  }

  // ---------- 提示 ----------

  private setStatus(text: string, tone?: 'dirty' | 'error'): void {
    this.header.setStatus(text, tone);
  }

  private toast(text: string): void {
    showToast(this.portal, this.t(text));
  }

  private drawer(title: string, items: { title: string; body: string; tone?: 'warn' | 'error' }[]): void {
    // 同一时刻只留一个抽屉；换内容前先把上一个的 Esc 监听与焦点归还撤掉
    this.drawerCleanup?.();
    this.drawerCleanup = showDrawer(
      this.portal,
      this.t(title),
      items.map((item) => ({ ...item, title: this.t(item.title), body: this.t(item.body) })),
      { closeLabel: this.t('关闭') }
    );
  }
}

// ---------- 工具 ----------

function injectBaseCss(doc: Document, css: string = baseCss): HTMLStyleElement {
  let style = doc.head.querySelector<HTMLStyleElement>('style[data-wp-base]');
  if (!style) {
    style = doc.createElement('style');
    style.setAttribute('data-wp-base', '');
    // 必须在所有编辑器样式之前：preflight + 主题是基线，editor.css 负责把编辑器自身的外观接过去
    doc.head.prepend(style);
  }
  // 包进 `wp.preflight` 层，否则无层 preflight 会压过所有分层规则（见 base.ts 的 preflightLayer）
  const wrapped = preflightLayer(css);
  if (style.textContent !== wrapped) style.textContent = wrapped;
  return style;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 供 main.ts 使用：把已有工程与容器拼起来 */
export function mountEditor(
  root: HTMLElement,
  project: Project = createEmptyProject(),
  config: EditorConfig<EditorApp> = {}
): EditorApp {
  return new EditorApp(root, project, config);
}

export { newNodeId, resolvePath, validate };
