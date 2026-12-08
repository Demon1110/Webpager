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
import { importBitmapFile, importSvgFile } from './assets/importAsset';
import { collectExternalImages, fetchExternalImage, MAX_LOCALIZE_IMAGES } from './assets/localizeImages';
import { CanvasSpotRegistry, type SpotReason } from './canvas/spots';
import { applyCommand, undoCommand, type Command, type Patch } from './commands/patch';
import { ChangeCoalescer, type CoalescedChange } from './core/changes';
import { CommandRegistry } from './core/commands';
import { resolveEditorConfig, type EditorConfig, type ResolvedEditorConfig } from './core/config';
import { EventBus } from './core/events';
import { I18n } from './core/i18n';
import { KeymapRegistry } from './core/keymaps';
import { Lifecycle, type LifecycleStage } from './core/lifecycle';
import { PluginManager, type PluginHistory, type PluginRecord } from './core/plugins';
import { SlotRegistry, type SlotContext, type SlotItem } from './core/slots';
import { DragController, type DragPayload } from './dnd/dragController';
import { exportProject, zipExport } from './export/exportProject';
import { CodeGeneratorRegistry } from './export/generators';
import { createFragmentFromHtml, createFragmentFromTemplate } from './fragments/createFromHtml';
import { addCustomFragment, loadCustomFragments, removeCustomFragment } from './fragments/customStore';
import { expandFragment } from './fragments/expand';
import { templateHtmlFromNode } from './fragments/fromNodes';
import { blockManager, libraryItem, libraryItemsByCategory, registerLibraryItem, type BlockCategory, type LibraryItem, type LibraryItemInput } from './fragments/library';
import { allFragments, fragmentIds, fragmentsCss, getFragment, setCustomFragments } from './fragments/registry';
import { collectFingerprint, type FingerprintEntry } from './geometry/fingerprint';
import { DEFAULT_MESSAGES } from './i18n/messages';
import { AssetManager } from './model/assets';
import { componentTypes, type ComponentCapabilities, type ComponentTypeDefinition } from './model/components';
import { deviceManager, deviceOf, devices, registerDevice, type DeviceBreakpoint } from './model/devices';
import { PageManager } from './model/pages';
import {
    bumpSanitizeStats,
    cloneSubtree,
    createElementNode,
    createEmptyProject,
    findNode,
    newNavItemId,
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
import type { AnimSpec, AssetMeta, Breakpoint, ElementNode, NavItem, Node, Page, PageNode, PasteWarning, Project, PropValue, SpacingToken, StyleIntent } from './model/types';
import { defaultAnim, MOTION_EASINGS, MOTION_JS, MOTION_PRESETS, MOTION_TRIGGERS } from './motion/motion';
import { defaultParsePipeline, type ParsePipeline } from './parse/pipeline';
import { buildOverrideCss, collectClassNames, renderNode, type RenderContext } from './render/renderNode';
import { probeTailwindRuntime, type RuntimeMode } from './runtime/probe';
import type { ImportResult } from './storage/projectIO';
import { downloadProject, importProject, projectFileName, serializeProject } from './storage/projectIO';
import { ProjectStore } from './storage/projectStore';
import { attrFieldsFor, BOOLEAN_ATTRS, groupTraits, isValidAttrName, registerTraits, urlAttrsOf, type AttrField } from './style/attrsSchema';
import { classifyToken, mergeClassTokens, removeClassToken } from './style/classTokens';
import { registerBuiltinControls, StyleControlRegistry, type StyleControl } from './style/controls';
import { CSS_FIELDS, CSS_GROUPS, cssField, isKnownCssProp, isValidCssValue, registerCssFields, registerCssGroup, type CssField } from './style/cssProps';
import { baseCss, buildBaseCss } from './styles/base';
import { groupKey, parseUtilityClass } from './tailwind/parseUtilityClass';
import { generateUtilityCss, mountTailwindRuntime, ruleForClass, type TailwindRuntimeHandle } from './tailwind/runtime';
import { panelManager, type PanelButton, type PanelRenderContext, type RailPanel, type RailPanelInput } from './ui/panels';
import { cssEscape, escapeAttr, escapeHtml, hexColorOf } from './util/escape';
import { validate } from './validate/validators';

const SPACING_OPTIONS: { value: SpacingToken; label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'xs', label: 'XS · 4' },
  { value: 'sm', label: 'SM · 8' },
  { value: 'md', label: 'MD · 16' },
  { value: 'lg', label: 'LG · 24' },
  { value: 'xl', label: 'XL · 40' }
];

const SWATCHES = ['#134e4a', '#0f766e', '#0d9488', '#14b8a6', '#ea580c', '#dc2626', '#475569', '#ffffff'];

/** 断点档的展示名（查设备表：`label` 带预览宽度，`range` 是媒体区间） */
function bpLabel(bp: string): string {
  const device = deviceOf(bp);
  return device ? `${device.label} ${device.width}` : bp;
}

/** 类名 token 里已经设置了该档隐藏（`sm:hidden` 之类），面板要提示冲突 */
function classHiddenBps(node: ElementNode): Breakpoint[] {
  return devices()
    .map((device) => device.id)
    .filter((bp) => node.classList.includes(`${bp}:hidden`));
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

/** 左侧"任意元素"快捷标签：插入的是空节点，不是预设组件 */
const ELEMENT_TAGS = ['div', 'section', 'p', 'h2', 'a', 'img', 'button', 'input', 'ul', 'li', 'span'];

/**
 * 画布尺寸档：`auto` 自适应 + 设备管理器里的每一档。
 * 不再写死 375/768/1024/1280 —— 宿主 / 插件注册的设备会自动出现在顶栏。
 */
interface ViewportPreset {
  id: string;
  label: string;
  width: number;
  height?: number;
}

function viewportPresets(): ViewportPreset[] {
  return [
    { id: 'auto', label: '自适应', width: 0 },
    ...deviceManager.getAll().map((device) => ({
      id: device.id,
      label: device.label,
      width: device.width,
      height: device.height && device.height > 0 ? device.height : undefined
    }))
  ];
}


/** 撤销栈条目。`mergeKey` + `at` 用于把连续同类操作合成一步（见 `commit` 的 mergeWindowMs） */
type HistoryEntry =
  | { kind: 'node'; pageId: string; command: Command; inverse: Command; mergeKey?: string; at?: number }
  | { kind: 'nav'; before: NavItem[]; after: NavItem[] }
  | { kind: 'pages'; before: Page[]; after: Page[] }
  | { kind: 'theme'; before: SiteTheme; after: SiteTheme };

/** 提交选项：合并窗口、静默（不进撤销栈） */
export interface CommitOptions {
  /** 同 key 且在窗口内的连续提交合并成一步；例如连续改字号传 `font-size:<nodeId>` */
  mergeKey?: string;
  /** 合并窗口（ms），默认 1200 */
  mergeWindowMs?: number;
  /** 只落盘与重绘，不进撤销栈（迁移、批量导入、插件程序化改动） */
  silent?: boolean;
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
  /** 右侧检查器页签：`page` / `element` / 插件页签（`plugin:<id>`） */
  private inspectorTab: string = 'page';
  /** 上一次检查器面对的节点，用来判断“是不是换了选中对象”从而自动切页签 */
  private lastInspectedId: string | null = null;
  /** 上一次已滚进可视区的节点，避免每次 render 都跳 */
  private revealedId: string | null = null;
  private history: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private readonly runtime: TailwindRuntimeHandle;
  /** 上一次写进 `<style data-wp-base>` 的文本，用来跳过无变化的重复写入 */
  private baseText = '';
  /** 存档编排：后端可换（IndexedDB / localStorage / 远端 / 宿主自定义），带防抖与降级 */
  private readonly store: ProjectStore<Project>;
  private readonly assetBytes = new Map<string, Uint8Array>();
  /** 资产字节 → object URL 缓存（画布与素材库缩略图共用，删素材 / 销毁时 revoke） */
  private readonly assetUrls = new Map<string, string>();
  /** 图片“更换”目标节点：弹窗里等用户上传或从素材库选一张后直接替换 */
  private imageReplaceTarget: string | null = null;
  private readonly drag: DragController;
  private viewport = 0;
  /** 当前画布尺寸档：`auto` 或设备管理器里的设备 id */
  private viewportId = 'auto';

  /** 正在抓外链图，避免导出按钮连点重复下载 */
  private localizing = false;
  /** `withSilent` 的嵌套深度：>0 时提交不入撤销栈 */
  private silentDepth = 0;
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
  private readonly statusEl: HTMLElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  /** 画布上的悬浮工具条（GrapesJS 式），常驻 body，随选中节点定位 */
  private floatBar: HTMLElement | null = null;
  private floatMenu: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, project: Project, config: EditorConfig<EditorApp> = {}) {
    this.config = resolveEditorConfig<EditorApp>(config);
    // 内置文案包打底，宿主 / 插件的 messages 覆盖同名键
    this.i18n = new I18n({ locale: this.config.locale, messages: {...DEFAULT_MESSAGES} });
    for (const [locale, messages] of Object.entries(this.config.messages)) this.i18n.addMessages(locale, messages);
    document.documentElement.lang = this.config.locale;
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
    this.project = project;
    this.selectedPageId = project.pages[0].id;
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
    });
    this.Assets.bindPreview((id) => this.assetSrcById(id));
    this.Undo = new UndoManager({
      canUndo: () => this.history.length > 0,
      canRedo: () => this.future.length > 0,
      depth: () => ({ undo: this.history.length, redo: this.future.length }),
      undo: () => this.undo(),
      redo: () => this.redo(),
      clear: () => {
        this.history = [];
        this.future = [];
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
      getAll: () => deviceManager.getAll(),
      add: (device) => {
        const dispose = registerDevice(device);
        this.persistCustomDevices();
        return () => {
          dispose();
          this.persistCustomDevices();
        };
      },
      update: (id, patch) => {
        const ok = deviceManager.update(id, patch);
        if (ok) this.persistCustomDevices();
        return ok;
      },
      remove: (id) => {
        const ok = deviceManager.remove(id);
        if (ok) this.persistCustomDevices();
        return ok;
      },
      breakpoints: () => deviceManager.breakpoints(),
      onChange: (listener) => deviceManager.onChange(listener),
      getSelected: () => this.viewportId,
      setSelected: (id) => this.setApiViewport(id)
    });
    this.Blocks = new BlockManagerApi();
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
    for (const device of this.config.devices) registerDevice(device);
    this.root.innerHTML = this.shell();
    this.canvas = this.must<HTMLElement>('#wp-canvas');
    this.inspector = this.must<HTMLElement>('#wp-inspector');
    this.statusEl = this.must<HTMLElement>('#wp-status');
    this.undoBtn = this.must<HTMLButtonElement>('#wp-undo');
    this.redoBtn = this.must<HTMLButtonElement>('#wp-redo');

    this.baseText = buildBaseCss(this.project.theme);
    injectBaseCss(document, this.baseText);
    this.runtime = mountTailwindRuntime(document);
    this.drag = new DragController({
      canvas: this.canvas,
      groupOf: (nodeId) => {
        const node = this.nodeOf(nodeId);
        return node?.kind === 'element' && node.fragment ? getFragment(node.fragment.id)?.group ?? 'inline' : 'inline';
      },
      pathOf: (nodeId) => this.pathOf(nodeId),
      findNode: (nodeId) => this.nodeOf(nodeId),
      rootInfo: () => ({ id: this.page().root.id, count: this.page().root.children?.length ?? 0 }),
      onDrop: (payload, target) => this.drop(payload, target),
      onDragStateChange: (active) => {
        this.canvas.dataset.dragging = String(active);
        this.floatBar?.classList.toggle('is-dragging', active);
        if (active) this.hideFloatMenu();
      }
    });

    this.bindChrome();
    // 设备表是全局单例：注册 / 删除 / 改宽高后，顶栏尺寸控件与检查器一起刷新
    this.offDevices = deviceManager.onChange(() => this.refreshViewportPresets());
    // 面板是运行时注册：插件 addPanel / addButton 后左栏自动重绘
    this.offPanels = panelManager.onChange(() => this.renderRail());
    registerBuiltinControls(this.styleControls);
    this.registerBuiltinSpots();
    this.registerBuiltinCommands();
    this.registerBuiltinKeymaps();
    this.commands.onEvent((event) => this.events.emit('command:state', event));
    // 命令状态变化时刷新面板按钮高亮（只在真有命令按钮时重绘）
    this.events.on('command:state', () => {
      if (panelManager.getPanels().some((panel) => panel.buttons.some((button) => button.command))) this.renderRail();
    });
    this.applyFeatureFlags();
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
      canUndo: this.history.length > 0,
      canRedo: this.future.length > 0,
      undoDepth: this.history.length,
      redoDepth: this.future.length,
      modalOpen: this.Modal.isOpen()
    };
  }

  /** 运行时改组件类型能力（`draggable / copyable / removable / styleable / layerable`） */
  setComponentCapabilities(typeId: string, patch: Partial<ComponentCapabilities>): boolean {
    return componentTypes.updateCapabilities(typeId, patch);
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
    const dispose = registerDevice(device);
    this.refreshViewportPresets();
    return () => {
      dispose();
      this.refreshViewportPresets();
    };
  }

  /** 当前设备表（含内置种子档与自定义档），宽高与媒体条件都在里面 */
  getDevices(): DeviceBreakpoint[] {
    return devices();
  }

  /** 注册一个片段库条目（插件用）；`category` 可给分类 id 或 `{ id, label, open }`，不存在会自动建分类 */
  registerLibraryItem(input: LibraryItemInput): () => void {
    const dispose = registerLibraryItem(input);
    this.renderRail();
    return () => {
      dispose();
      this.renderRail();
    };
  }

  /** 新增 / 更新一个片段库分类（GrapesJS `blockManager.add(id, { label, open })` 的对应物） */
  addBlockCategory(input: { id: string; label?: string; open?: boolean; order?: number }): BlockCategory {
    const category = blockManager.addCategory(input);
    this.renderRail();
    return category;
  }

  removeBlockCategory(id: string): boolean {
    const ok = blockManager.removeCategory(id);
    if (ok) this.renderRail();
    return ok;
  }

  /** 当前分类列表（含默认展开状态） */
  getBlockCategories(): BlockCategory[] {
    return blockManager.getCategories();
  }

  /** 运行时设置某分类的展开状态（写回工程，和用户点三角一致） */
  setBlockCategoryOpen(id: string, open: boolean): void {
    if (!blockManager.setCategoryOpen(id, open)) return;
    this.project.libraryOpen = { ...(this.project.libraryOpen ?? {}), [id]: open };
    this.persist();
    this.renderRail();
  }

  /**
   * 新增 / 更新左栏面板（对应 GrapesJS `editor.Panels.addPanel({ id, label, visible, buttons })`）。
   * 传 `render` 就自带 HTML；只传 `buttons` 就渲染成按钮列。内置 `library` / `elements` 不可删除。
   */
  addPanel(input: RailPanelInput): RailPanel {
    return panelManager.addPanel(input);
  }

  removePanel(id: string): boolean {
    return panelManager.removePanel(id);
  }

  getPanels(): RailPanel[] {
    return panelManager.getPanels();
  }

  getPanel(id: string): RailPanel | null {
    return panelManager.getPanel(id);
  }

  setPanelVisible(id: string, visible: boolean): boolean {
    return panelManager.setPanelVisible(id, visible);
  }

  /** 左侧图标条切换：同一时刻只显示一块面板内容（片段 / 素材 / 插件面板各自独立） */
  setActivePanel(id: string): boolean {
    return panelManager.setActivePanel(id);
  }

  getActivePanel(): RailPanel | null {
    return panelManager.getActivePanel();
  }

  /**
   * 新增一个左侧「分类」（= 图标条上的一个新 tab）。内部与 `addPanel` 同一套注册表：
   * 传 `icon` / `render` / `buttons` 即可，创建后默认只加图标，不抢当前面板。
   */
  addPanelCategory(input: RailPanelInput): RailPanel {
    return panelManager.addPanel(input);
  }

  removePanelCategory(id: string): boolean {
    return panelManager.removePanel(id);
  }

  getPanelCategories(): RailPanel[] {
    return panelManager.getPanels();
  }

  /** 面板加按钮（GrapesJS `panel.get('buttons').add({...})`）：命令优先，其次 `onClick` */
  addPanelButton(panelId: string, button: PanelButton): PanelButton | null {
    return panelManager.addButton(panelId, button);
  }

  removePanelButton(panelId: string, buttonId: string): boolean {
    return panelManager.removeButton(panelId, buttonId);
  }

  getPanelButton(panelId: string, buttonId: string): PanelButton | null {
    return panelManager.getButton(panelId, buttonId);
  }

  /** 手动切按钮高亮；有 `command` 的按钮渲染时以命令 `isActive()` 为准 */
  setPanelButtonActive(panelId: string, buttonId: string, active: boolean): boolean {
    return panelManager.setButtonActive(panelId, buttonId, active);
  }

  /** GrapesJS 风格入口：`editor.Keymaps.add / get / getAll / update / remove`，与 `editor.keymaps` 同一实例 */
  get Keymaps(): KeymapRegistry<EditorApp> {
    return this.keymaps;
  }

  /**
   * 注册组件类型（GrapesJS `Components.addType` 的对应物）：标记识别、默认属性、
   * 能力开关、生命周期钩子，全部作用在普通节点上，不引入第二套结构。
   */  registerComponentType(definition: ComponentTypeDefinition, options: { override?: boolean } = {}): boolean {
    const ok = componentTypes.register(definition, options);
    if (ok) {
      // 新类型可能命中现有节点：补打标后重绘
      for (const page of this.project.pages) componentTypes.recognize(page.root);
      this.render();
    }
    return ok;
  }

  unregisterComponentType(id: string): boolean {
    return componentTypes.unregister(id);
  }

  /** 已注册的组件类型（插件可据此判断是否已有同名类型） */
  getComponentTypes(): ComponentTypeDefinition[] {
    return componentTypes.list();
  }

  /** 节点当前识别到的类型（没有则 null） */
  componentTypeOf(nodeId: string): ComponentTypeDefinition | null {
    const node = this.nodeOf(nodeId);
    return node?.kind === 'element' ? componentTypes.resolve(node) : null;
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

  /** 顶栏扩展点：插件追加自己的按钮，返回移除函数 */
  addHeaderButton(action: {
    id: string;
    label: string;
    title?: string;
    onClick: (editor: EditorApp) => void;
  }): () => void {
    return this.addSlot({
      id: action.id,
      slot: 'header',
      button: {
        label: action.label,
        title: action.title,
        buttonClass: 'wp-btn',
        onClick: (editor) => action.onClick(editor)
      }
    });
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
    this.spots.destroy();
    this.floatBar?.remove();
    this.floatBar = null;
    this.events.clear();
    this.commands.clear();
    this.keymaps.clear();
    this.plugins.clear();
    this.root.innerHTML = '';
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
        if (tab === 'element' && !this.selectedId) return false;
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
      if (document.querySelector('.wp-modal-overlay') || document.querySelector('.wp-drawer')) return;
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
    this.undoBtn.disabled = this.history.length === 0;
    this.redoBtn.disabled = this.future.length === 0;
  }

  /** 自定义设备落盘（内置档不写） */
  private persistCustomDevices(): void {
    this.project.customDevices = deviceManager
      .getAll()
      .filter((device) => !device.builtin)
      .map((device) => ({ ...device }));
    this.persist();
  }

  private setApiViewport(id: string): boolean {
    if (id !== 'auto' && !deviceManager.get(id)) return false;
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
    for (const device of next.customDevices ?? []) registerDevice(device);
    for (const page of this.project.pages) componentTypes.recognize(page.root);
    for (const [categoryId, open] of Object.entries(this.project.libraryOpen ?? {})) {
      blockManager.setCategoryOpen(categoryId, open, { silent: true });
    }
    this.renderRail();
    this.selectedId = null;
    this.history = [];
    this.future = [];
    const nameInput = this.root.querySelector<HTMLInputElement>('#wp-project-name');
    if (nameInput) nameInput.value = this.project.name;
    const migrated = this.expandLegacyInstances();
    this.persist();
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
    <div class="wp-header">
      <span class="wp-brand"><span class="wp-brand-mark">W</span>Webpager</span>
      <input id="wp-project-name" class="wp-project-name" aria-label="${escapeAttr(this.t('工程名称'))}" value="${escapeAttr(this.project.name)}">
      <span id="wp-status" class="wp-status">${escapeHtml(this.t('header.saved'))}</span>
      <span class="wp-header-spacer"></span>
      <div class="wp-actions">
        <button id="wp-undo" class="wp-icon-btn" type="button" aria-label="${escapeAttr(this.t('header.undo'))}" title="${escapeAttr(
          this.t('header.undo')
        )} ⌘Z">${ICON.undo}</button>
        <button id="wp-redo" class="wp-icon-btn" type="button" aria-label="${escapeAttr(this.t('header.redo'))}" title="${escapeAttr(
          this.t('header.redo')
        )} ⇧⌘Z">${ICON.redo}</button>
        <button id="wp-paste" class="wp-btn" type="button">${ICON.paste} ${escapeHtml(this.t('header.pasteFragment'))}</button>
        <button id="wp-import" class="wp-btn" type="button">${ICON.upload} ${escapeHtml(this.t('header.importProject'))}</button>
        <button id="wp-save-json" class="wp-btn" type="button">${ICON.download} ${escapeHtml(this.t('header.exportProject'))}</button>
        <button id="wp-fingerprint" class="wp-btn" type="button">${ICON.target} 几何指纹</button>
        <button id="wp-export" class="wp-btn wp-btn--primary" type="button">${ICON.package} ${escapeHtml(
          this.t('header.exportSite')
        )}</button>
        <span id="wp-header-slot" class="wp-header-slot"></span>
      </div>
    </div>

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
      <div class="wp-stage-bar">
        <div class="wp-pages" id="wp-pages" role="tablist" aria-label="${escapeAttr(this.t('页面'))}"></div>
        <div class="wp-seg" id="wp-viewport-seg" role="group" aria-label="${escapeAttr(this.t('画布宽度'))}">
          ${this.viewportPresetsHtml()}
        </div>
        <span class="wp-stage-bar-spacer"></span>
        <span class="wp-chip" id="wp-canvas-meta">${this.t('节点数', { count: 0 })}</span>
        <span class="wp-chip" id="wp-class-meta">${this.t('类名数', { count: 0 })}</span>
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
    this.must<HTMLInputElement>('#wp-project-name').addEventListener('change', (event) => {
      const value = (event.target as HTMLInputElement).value.trim();
      this.project.name = value || '未命名站点';
      this.persist();
      this.setStatus(this.t('header.saved'));
    });

    this.undoBtn.addEventListener('click', () => this.undo());
    this.redoBtn.addEventListener('click', () => this.redo());

    // 片段：点击插入到根末尾；指针拖动作为补充
    this.must<HTMLElement>('#wp-frag-list').addEventListener('pointerdown', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-frag-del]')) return;
      const card = target.closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      const fragmentId = card.dataset.fragment!;
      event.preventDefault();
      this.drag.start(event, {
        kind: 'fragment',
        fragmentId,
        label: card.querySelector<HTMLElement>('.wp-frag-name, .wp-comp-name')?.textContent?.trim() || undefined,
        icon: card.querySelector<HTMLElement>('.wp-frag-thumb, .wp-comp-ico')?.innerHTML
      });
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
      const card = (event.target as HTMLElement).closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      event.preventDefault();
      this.insertFragment(card.dataset.fragment!, this.page().root.id, undefined);
    });

    this.must<HTMLButtonElement>('#wp-paste').addEventListener('click', () => this.openPasteDialog());
    this.must<HTMLButtonElement>('#wp-rail-paste').addEventListener('click', () => this.openPasteDialog());
    this.must<HTMLElement>('#wp-rail-tabs').addEventListener('click', (event) => {
      const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-panel-tab]');
      if (!tab) return;
      panelManager.setActivePanel(tab.dataset.panelTab!);
    });

    this.must<HTMLInputElement>('#wp-search').addEventListener('input', (event) => {
      this.applyFragFilter((event.target as HTMLInputElement).value);
    });

    this.bindViewportButtons();

    this.canvas.addEventListener('click', (event) => {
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

    // 画布内移动：Alt + 拖动
    this.canvas.addEventListener('pointerdown', (event) => {
      if (!event.altKey) return;
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-wp-id]');
      if (!target) return;
      const targetNode = target.dataset.wpId ? this.nodeOf(target.dataset.wpId) : null;
      if (targetNode?.kind === 'element' && targetNode.locked) {
        this.toast('该图层已锁定，先在右侧「图层」里解锁');
        return;
      }
      if (!componentTypes.can(targetNode, 'draggable')) {
        this.toast('这个组件类型不允许拖动');
        return;
      }
      event.preventDefault();
      this.selectedId = target.dataset.wpId!;
      this.drag.start(event, { kind: 'node', nodeId: target.dataset.wpId! });
    });

    this.must<HTMLButtonElement>('#wp-export').addEventListener('click', () => void this.exportSite());
    this.must<HTMLButtonElement>('#wp-save-json').addEventListener('click', () => {
      downloadBlob(downloadProject(this.project), projectFileName(this.project));
      this.toast('工程 JSON 已导出');
    });
    this.must<HTMLButtonElement>('#wp-fingerprint').addEventListener('click', () => void this.runFingerprint());

    const jsonInput = this.must<HTMLInputElement>('#wp-file-json');
    this.must<HTMLButtonElement>('#wp-import').addEventListener('click', () => jsonInput.click());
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
        if (target && this.nodeOf(target)?.kind === 'element') {
          this.Assets.register(imported.meta, imported.blob);
          this.replaceImageNode(target, imported.meta.id);
          this.Modal.close();
          return;
        }
        this.addAsset(imported.meta, imported.blob);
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
      for (const file of files) {
        try {
          const imported = file.type === 'image/svg+xml' ? importSvgFile(file) : await importBitmapFile(file);
          this.Assets.add(imported);
          added += 1;
        } catch (error) {
          this.toast(`「${file.name}」导入失败：${String(error)}`);
        }
      }
      if (added) {
        this.persist();
        this.renderRail();
        this.toast(this.t('已加入素材库', { count: added }));
      }
    });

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
      for (const page of this.project.pages) componentTypes.recognize(page.root);
      // 工程里存的自定义设备先注册，顶栏尺寸档与检查器才能跟上
      for (const device of saved.customDevices ?? []) registerDevice(device);
      // 片段库分类折叠状态：静默灌入，等 render() 统一重绘
      for (const [categoryId, open] of Object.entries(saved.libraryOpen ?? {})) {
        blockManager.setCategoryOpen(categoryId, open, { silent: true });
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
    const ctx: RenderContext = { mode: 'export', nav: this.project.nav, assets: this.project.assets, overrides: new Map() };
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
        slotsHtml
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

  private commit(label: string, patches: Patch[], keepInspector = false, options: CommitOptions = {}): void {
    const pageId = this.page().id;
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

    const silent = options.silent === true || this.silentDepth > 0;
    if (!silent) {
      const at = Date.now();
      const last = this.history.at(-1);
      const canMerge =
        Boolean(options.mergeKey) &&
        last?.kind === 'node' &&
        last.mergeKey === options.mergeKey &&
        last.pageId === pageId &&
        at - (last.at ?? 0) <= (options.mergeWindowMs ?? 1200);
      if (canMerge && last?.kind === 'node') {
        // 正向追加、逆向前插：撤销时先还原后一次改动，顺序与逐步撤销一致
        last.command.patches = [...last.command.patches, ...filled];
        last.inverse.patches = [...result.inverse.patches, ...last.inverse.patches];
        last.at = at;
      } else {
        this.history.push({ kind: 'node', pageId, command, inverse: result.inverse, mergeKey: options.mergeKey, at });
      }
      this.future = [];
    }

    this.persist();
    // 属性面板连续录入时保留检查器 DOM，避免每改一项就丢焦点
    if (keepInspector) this.renderCanvas();
    else this.render();
    this.changes.push({ label, pageId, patches: filled.length });
    this.Undo.notify();
  }

  /** 组件类型生命周期：把 insert / remove 补丁里的子树逐节点广播，并跑类型的 onInsert / onRemove */
  private notifyNodeLifecycle(pageId: string, patches: Patch[]): void {
    for (const patch of patches) {
      const snapshot = patch.op === 'insert' ? patch.after : patch.op === 'remove' ? patch.before : null;
      if (!snapshot || !('kind' in snapshot)) continue;
      const hook = patch.op === 'insert' ? 'insert' : 'remove';
      const visit = (node: Node) => {
        if (node.kind !== 'element') return;
        const componentType = componentTypes.resolve(node)?.id ?? node.componentType ?? null;
        this.events.emit(hook === 'insert' ? 'editor:node-inserted' : 'editor:node-removed', {
          node,
          componentType,
          pageId
        });
        componentTypes.runHook(node, hook, this);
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

  /** 导航与页面级改动：整段快照入栈，撤销同样可逆 */
  private commitSnapshot(kind: 'nav' | 'pages', mutate: () => void, keepInspector = false): void {
    if (kind === 'nav') {
      const before = structuredClone(this.project.nav);
      mutate();
      const after = structuredClone(this.project.nav);
      if (this.silentDepth === 0) this.history.push({ kind: 'nav', before, after });
    } else {
      const before = structuredClone(this.project.pages);
      mutate();
      if (!this.project.pages.some((page) => page.id === this.selectedPageId)) {
        this.selectedPageId = this.project.pages[0].id;
      }
      const after = structuredClone(this.project.pages);
      if (this.silentDepth === 0) this.history.push({ kind: 'pages', before, after });
    }
    if (this.silentDepth === 0) this.future = [];
    this.persist();
    if (keepInspector) this.renderCanvas();
    else this.render();
    this.changes.push({ label: `保存${kind === 'nav' ? '导航' : '页面'}`, pageId: this.selectedPageId, patches: 0 });
    this.Undo.notify();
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
    if (this.silentDepth === 0) {
      this.history.push({ kind: 'theme', before, after: structuredClone(after) });
      this.future = [];
    }
    this.applyBaseCss();
    this.applyCanvasScheme();
    this.persist();
    this.undoBtn.disabled = false;
    this.redoBtn.disabled = true;
    this.changes.push({ label: '修改站点主题', pageId: this.selectedPageId, patches: 0 });
    this.Undo.notify();
  }

  private undo(): void {
    const entry = this.history.pop();
    if (!entry) return;
    this.applyHistory(entry, 'undo');
    this.future.push(entry);
    this.persist();
    this.render();
    // 撤销也广播一次 change：插件不必自己监听 render 才能跟上节点数
    this.changes.push({ label: '撤销', pageId: this.selectedPageId, patches: 0 });
    this.Undo.notify();
  }

  private redo(): void {
    const entry = this.future.pop();
    if (!entry) return;
    this.applyHistory(entry, 'redo');
    this.history.push(entry);
    this.persist();
    this.render();
    this.changes.push({ label: '重做', pageId: this.selectedPageId, patches: 0 });
    this.Undo.notify();
  }

  private applyHistory(entry: HistoryEntry, direction: 'undo' | 'redo'): void {
    if (entry.kind === 'node') {
      this.project =
        direction === 'undo'
          ? undoCommand(this.project, entry.inverse, entry.pageId)
          : applyCommand(this.project, entry.command, entry.pageId).project;
      return;
    }
    if (entry.kind === 'nav') {
      this.project.nav = structuredClone(direction === 'undo' ? entry.before : entry.after);
      return;
    }
    if (entry.kind === 'theme') {
      this.project.theme = structuredClone(direction === 'undo' ? entry.before : entry.after);
      return;
    }
    this.project.pages = structuredClone(direction === 'undo' ? entry.before : entry.after);
    if (!this.project.pages.some((page) => page.id === this.selectedPageId)) {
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
      props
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

  private drop(payload: DragPayload, target: { parentPath: string[]; index: number; slot?: string }): void {
    const containerId = target.parentPath.at(-1);
    if (!containerId) return;
    if (payload.kind === 'fragment' && payload.fragmentId) {
      this.insertFragment(payload.fragmentId, containerId, target.slot, target.index);
      return;
    }
    if (payload.kind === 'node' && payload.nodeId && payload.nodeId !== containerId) {
      const location = this.locationOf(payload.nodeId);
      if (!location) return;
      this.commit('移动节点', [
        {
          op: 'move',
          path: target.parentPath,
          slot: target.slot,
          fromSlot: location.slot,
          before: { parentId: location.parentId, index: location.index },
          after: { parentId: containerId, index: target.index }
        }
      ]);
    }
  }

  /** 节点在父级中的位置：父节点 id + 插槽名 + 下标 */
  private locationOf(nodeId: string): { parentId: string; slot?: string; index: number } | null {
    const visit = (node: Node): { parentId: string; slot?: string; index: number } | null => {
      if (node.kind === 'text') return null;
      const childIndex = (node.children ?? []).findIndex((child) => child.id === nodeId);
      if (childIndex >= 0) return { parentId: node.id, index: childIndex };
      for (const [name, list] of Object.entries(node.slots ?? {})) {
        const index = list.findIndex((child) => child.id === nodeId);
        if (index >= 0) return { parentId: node.id, slot: name, index };
      }
      for (const child of node.children ?? []) {
        const hit = visit(child);
        if (hit) return hit;
      }
      for (const list of Object.values(node.slots ?? {})) {
        for (const child of list) {
          const hit = visit(child);
          if (hit) return hit;
        }
      }
      return null;
    };
    return visit(this.page().root);
  }

  private removeNode(nodeId: string): void {
    if (nodeId === this.page().root.id) return;
    const path = this.pathOf(nodeId);
    const location = this.locationOf(nodeId);
    const node = this.nodeOf(nodeId);
    if (!path || !location || !node) return;
    if (!componentTypes.can(node, 'removable')) {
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

  private addAsset(meta: AssetMeta, blob: Blob | null): void {
    this.Assets.register(meta, blob);
    this.insertAssetNode(meta.id);
    this.toast('图片已加入素材');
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

  /** 素材被哪些节点引用（跨全部页面，含插槽） */
  private assetUsage(id: string): { count: number; nodeIds: string[] } {
    const nodeIds: string[] = [];
    const visit = (node: Node) => {
      if (node.kind !== 'element') return;
      if (node.assetId === id) nodeIds.push(node.id);
      for (const child of node.children ?? []) visit(child);
      for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
    };
    for (const page of this.project.pages) visit(page.root);
    return { count: nodeIds.length, nodeIds: nodeIds.slice(0, 20) };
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
    const node = this.nodeOf(nodeId);
    if (!node || node.kind !== 'element') return null;
    if (node.tag === 'img') return node.id;
    const found: string[] = [];
    const visit = (current: Node) => {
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
      content: this.imagePickerHtml(assets),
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

  private imagePickerHtml(assets: AssetMeta[]): string {
    const tiles = assets
      .map((asset) => {
        const src = this.assetSrcById(asset.id);
        return `<button type="button" class="wp-img-pick" data-pick-asset="${escapeAttr(asset.id)}" title="${escapeAttr(
          this.t('使用这张图片')
        )}">
          <span class="wp-img-pick-thumb">${src ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(asset.alt)}" loading="lazy">` : '▧'}</span>
          <span class="wp-img-pick-name">${escapeHtml(asset.fileName)}</span>
        </button>`;
      })
      .join('');
    return `<div class="wp-img-picker">
      <div class="wp-img-picker-head">
        <button type="button" class="wp-btn wp-btn--sm" id="wp-img-pick-upload">${this.t('上传新图片')}</button>
        <span class="wp-empty-hint">${this.t('支持 PNG / JPEG / WebP / SVG，位图自动转 WebP。')}</span>
      </div>
      ${
        assets.length
          ? `<div class="wp-img-picker-grid">${tiles}</div>`
          : `<p class="wp-empty-hint">${this.t('素材库还没有图片，先上传一张吧。')}</p>`
      }
    </div>`;
  }

  // ---------- 渲染 ----------

  private render(): void {
    if (this.lifecycle.is('destroyed')) return;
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
    const device = deviceManager.get(this.viewportId);
    if (device && device.media.trim() !== '') this.canvas.dataset.wpBp = device.id;
    else delete this.canvas.dataset.wpBp;
  }

  /** 顶栏尺寸分段控件：自适应 + 设备管理器里的每一档（宽度 / 高度都来自设备） */
  private viewportPresetsHtml(): string {
    return viewportPresets()
      .map(
        (preset) =>
          `<button type="button" data-viewport="${escapeAttr(preset.id)}"${
            preset.height ? ` title="${escapeAttr(`${preset.width}×${preset.height}`)}"` : ''
          } aria-pressed="${preset.id === this.viewportId}">${escapeHtml(preset.label)}</button>`
      )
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
    const preset = viewportPresets().find((item) => item.id === id) ?? viewportPresets()[0];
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
    const preset = viewportPresets().find((item) => item.id === this.viewportId);
    const frame = this.root.querySelector<HTMLElement>('#wp-canvas-frame');
    if (!frame) return;
    const width = preset?.width ?? this.viewport;
    frame.style.maxWidth = width > 0 ? `${width}px` : '100%';
    frame.style.minHeight = preset?.height ? `${preset.height}px` : '';
  }

  /** 设备表变了（注册 / 删除 / 改宽高）：顶栏分段控件重绘，当前档位按 id 保留 */
  private refreshViewportPresets(): void {
    const seg = this.root.querySelector<HTMLElement>('#wp-viewport-seg');
    if (seg) {
      const keep = this.viewportId;
      seg.innerHTML = this.viewportPresetsHtml();
      this.bindViewportButtons();
      this.selectViewport(viewportPresets().some((item) => item.id === keep) ? keep : 'auto');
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
    const scheme = this.theme().scheme;
    const systemDark = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
    const dark =
      scheme === 'dark' ? true
        : scheme === 'light' ? false
          : scheme === 'switch' ? this.previewDark
            : systemDark;
    this.canvas.classList.toggle('dark', dark);
    this.canvas.classList.toggle('light', !dark);
    this.canvas.dataset.wpScheme = dark ? 'dark' : 'light';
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
      if (button) {
        button.disabled = restricted;
        button.title = restricted ? this.t('受限模式下不可用：Tailwind 运行时未生效') : '';
      }
    }
  }

  private renderCanvas(): void {
    this.applyBaseCss();
    this.applyCanvasScheme();
    this.applyViewportBreakpoint();
    const page = this.page();
    const overrides = new Map<string, string[]>();
    const ctx: RenderContext = {
      mode: 'editor',
      nav: this.project.nav,
      assets: this.project.assets,
      resolveAssetSrc: (asset) => this.assetSrcById(asset.id),
      overrides,
      restricted: this.runtimeMode === 'restricted',
      ruleDecls: nodeRuleDeclMap(page.styles, this.project.globalStyles)
    };
    const renderedHtml = page.root.children?.length
      ? renderNode(page.root, ctx)
      : `<div class="wp-canvas-empty">${this.t('从左侧拖一个片段到这里开始搭建页面')}</div>`;
    this.canvas.innerHTML = renderedHtml;
    this.runtime.replace(this.runtimeMode === 'restricted' ? [] : collectClassNames(page.root));

    // 覆盖类（意图 + CSS 属性面板）注入画布，与导出的 css/site.css 同一份文本。
    // 断点隐藏只在导出时落媒体查询；画布按当前预览档用 `data-wp-hidden` + editor.css 规则，
    // 否则媒体查询会跟着浏览器窗口宽度走，与 375/768/1024/1280 的档位选择对不上。
    const overrideCss = buildOverrideCss(overrides);
    let overrideStyle = document.getElementById('wp-overrides') as HTMLStyleElement | null;
    if (!overrideStyle) {
      overrideStyle = document.createElement('style');
      overrideStyle.id = 'wp-overrides';
      document.head.appendChild(overrideStyle);
    }
    if (overrideStyle.textContent !== overrideCss) overrideStyle.textContent = overrideCss;

    // 本页样式集里"通用选择器规则"（`.hero` / `section > h1`）直接注入画布，
    // 与导出时 `css/pages/<page>.css` 是同一份文本
    let pageStyle = document.getElementById('wp-page-styles') as HTMLStyleElement | null;
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = 'wp-page-styles';
      document.head.appendChild(pageStyle);
    }
    const pageCss = genericRulesCss(page.styles);
    if (pageStyle.textContent !== pageCss) pageStyle.textContent = pageCss;

    if (this.selectedId) {
      const el = this.canvas.querySelector<HTMLElement>(`[data-wp-id="${cssEscape(this.selectedId)}"]`);
      el?.classList.add('wp-selected');
      // 选中变化时把节点带进可视区（只滚画布这一栏，不动窗口与其它栏）
      if (el && this.revealedId !== this.selectedId) {
        const scroller = el.closest<HTMLElement>('.wp-stage-scroll');
        if (scroller) {
          const box = el.getBoundingClientRect();
          const view = scroller.getBoundingClientRect();
          if (box.top < view.top + 8 || box.bottom > view.bottom - 8) {
            scroller.scrollTop += box.top - view.top - 24;
          }
        }
        this.revealedId = this.selectedId;
      }
    }

    this.must<HTMLElement>('#wp-canvas-meta').textContent = `${this.t('节点数', { count: countNodes(page.root) })}`;
    const classMeta = this.must<HTMLElement>('#wp-class-meta');
    const missing = this.runtime.unresolved();
    classMeta.textContent = `${this.t('类名生效数', { count: this.runtime.size, active: this.runtime.resolved })}`;
    classMeta.title = missing.length
      ? `以下类名没有生成规则（拼写不对或运行时未支持）：\n${missing.slice(0, 30).join('\n')}${missing.length > 30 ? `\n… 共 ${missing.length} 个` : ''}`
      : '画布内所有类名都已生成规则';
    this.undoBtn.disabled = this.history.length === 0;
    this.redoBtn.disabled = this.future.length === 0;
    this.renderPages();
    this.refreshSpots('frame');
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

    // 拖动按钮：直接启动画布内移动（等价于 Alt + 拖动），拖动期间工具条让出命中。
    // 用委托而不是逐个绑定，插槽重绘后依然有效。
    bar.addEventListener('pointerdown', (event) => {
      const move = (event.target as HTMLElement).closest<HTMLElement>('[data-float-action="move"]');
      if (!move || !this.selectedId) return;
      const node = this.nodeOf(this.selectedId);
      if (!componentTypes.can(node, 'draggable')) {
        this.toast('这个组件类型不允许拖动');
        return;
      }
      event.preventDefault();
      this.drag.start(event, { kind: 'node', nodeId: this.selectedId });
    });

    document.body.append(bar);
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
      <button type="button" data-float-action="select-parent" title="${escapeAttr(this.t('选中父级'))}">↑</button>
      <button type="button" data-float-action="move" title="${escapeAttr(this.t('拖动调整位置'))}">✥</button>
      <button type="button" data-float-action="duplicate" title="${escapeAttr(this.t('复制节点'))}">⧉</button>
      <button type="button" data-float-action="delete" title="${escapeAttr(this.t('删除节点'))}" class="wp-float-danger">✕</button>
      <button type="button" data-float-action="more" title="${escapeAttr(this.t('更多操作'))}">⋯</button>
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
      <button type="button" data-menu-action="up">${this.t('上移一层')}</button>
      <button type="button" data-menu-action="down">${this.t('下移一层')}</button>
      <button type="button" data-menu-action="select-parent">${this.t('选中父级')}</button>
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
    document.body.append(menu);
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
  }  private positionFloatBar(): void {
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
    const height = 32;
    const viewTop = (view?.top ?? 0) + 4;
    const viewBottom = (view?.bottom ?? window.innerHeight) - height - 4;
    const above = box.top - height - 6;
    // 元素顶部滚出时把工具条吸附在可视区顶部，仍可点到；完全离开才隐藏
    const top = Math.min(Math.max(above >= viewTop ? above : box.top + 4, viewTop), viewBottom);
    bar.hidden = false;
    bar.style.top = `${top}px`;
    bar.style.left = `${Math.max(8, Math.min(box.right - 150, window.innerWidth - 160))}px`;
  }

  // ---------- 片段库（内置 + 自建） ----------

  private renderRail(): void {
    if (this.lifecycle.is('destroyed')) return;
    const host = this.must<HTMLElement>('#wp-frag-list');

    const card = (item: LibraryItem) => `
      <div class="wp-frag" data-fragment="${item.id}" role="button" tabindex="0" title="${escapeAttr(this.t('拖到画布或点击插入'))}">
        <span class="wp-frag-thumb">${iconOf(item.group)}</span>
        <span class="wp-frag-body">
          <span class="wp-frag-name">${escapeHtml(this.t(item.label))}</span>
          <span class="wp-frag-meta">${escapeHtml(this.t(item.group))} · ${this.t('片段参数数', { count: item.fragment.params.length })}${
            item.fragment.slots.length ? ` · ${this.t('片段插槽数', { count: item.fragment.slots.length })}` : ''
          }</span>
        </span>
        ${item.removable ? `<button class="wp-frag-del" type="button" data-frag-del="${item.id}" aria-label="${escapeAttr(this.t('删除片段'))} ${escapeAttr(item.label)}">×</button>` : ''}
      </div>`;

    const tile = (item: LibraryItem) => `
      <div class="wp-comp" data-fragment="${item.id}" data-cat="${escapeAttr(item.group)}" role="button" tabindex="0" title="${escapeAttr(this.t('点击插入或拖到画布'))}">
        <span class="wp-comp-ico">${iconOf(item.group)}</span>
        <span class="wp-comp-name">${escapeHtml(this.t(item.label))}</span>
      </div>`;

    const categories = blockManager.getCategories();

    const categoriesHtml = categories
      .map((category) => {
        const catItems = libraryItemsByCategory(category.id);
        // 「插件提供」只在真有插件条目时出现；「自建片段」始终出现（空态给导入提示）
        if (!catItems.length && category.id !== 'custom') return '';
        const body =
          category.id === 'basic'
            ? `<div class="wp-comp-grid">${[...new Set(catItems.map((item) => item.group))]
                .map(
                  (group) => `
              <div class="wp-comp-cat" data-cat-label="${escapeAttr(group)}">${escapeHtml(this.t(group))}</div>
              ${catItems.filter((item) => item.group === group).map(tile).join('')}`
                )
                .join('')}</div>`
            : catItems.length
              ? catItems.map(card).join('')
              : `<p class="wp-frag-empty">${this.t('把 Tailblocks 的 HTML 粘进来，就能存成自己的片段。')}</p>`;
        return `
      <section class="wp-rail-sec" data-filterable="1" data-cat-section="${escapeAttr(category.id)}">
        <button class="wp-rail-group wp-rail-toggle" type="button" data-cat-toggle="${escapeAttr(
          category.id
        )}" aria-expanded="${category.open}" aria-controls="wp-cat-${escapeAttr(category.id)}" title="${escapeAttr(
          this.t('展开或收起分类')
        )}">
          <span class="wp-rail-tri" aria-hidden="true">▾</span>
          <span class="wp-rail-label">${escapeHtml(this.t(category.label))}</span>
          <span class="wp-chip">${catItems.length}</span>
        </button>
        <div class="wp-rail-body" id="wp-cat-${escapeAttr(category.id)}"${category.open ? '' : ' hidden'}>
          ${body}
        </div>
      </section>`;
      })
      .join('');

    const elementsHtml = `<section class="wp-rail-sec" data-element-sec="1">
        <div class="wp-rail-group">${this.t('任意元素')} <span class="wp-chip">HTML</span></div>
        <div class="wp-el-grid">
          ${ELEMENT_TAGS.map((tag) => `<button class="wp-el" type="button" data-element="${tag}" title="${escapeAttr(this.t('插入 &lt;${tag}&gt;'))}">&lt;${tag}&gt;</button>`).join('')}
        </div>
        <div class="wp-el-add">
          <input class="wp-input" id="wp-el-tag" placeholder="${escapeAttr(this.t('任意标签，如 figure'))}" aria-label="${escapeAttr(this.t('标签名'))}">
          <button class="wp-btn" type="button" id="wp-el-insert">${this.t('插入')}</button>
        </div>
        <p class="wp-frag-empty">${this.t('插入的是空节点，样式与属性都在右侧面板里配——任何元素都是可拖拽的节点。')}</p>
      </section>`;

    // 面板按 PanelManager 组装：左侧图标条 + 只渲染当前激活面板（片段 / 素材 / 元素互不混排）
    const visiblePanels = panelManager.getPanels().filter((panel) => panel.visible);
    const activePanel = panelManager.getActivePanel();
    const pendingNodes: Array<{ panelId: string; node: HTMLElement }> = [];

    let paneHtml = '';
    if (activePanel?.id === 'library') paneHtml = categoriesHtml;
    else if (activePanel?.id === 'assets') paneHtml = this.assetsPanelHtml();
    else if (activePanel?.id === 'elements') paneHtml = elementsHtml;
    else if (activePanel) paneHtml = this.customPanelHtml(activePanel, pendingNodes);

    const tabsHtml = visiblePanels
      .map((panel) => {
        const active = panel.id === activePanel?.id;
        return `<button class="wp-rail-tab${active ? ' is-active' : ''}" type="button" role="tab" data-panel-tab="${escapeAttr(
          panel.id
        )}" aria-selected="${active}" aria-controls="wp-frag-list" aria-label="${escapeAttr(this.t(panel.label))}" title="${escapeAttr(
          this.t(panel.label)
        )}">
          <span class="wp-rail-tab-ico" aria-hidden="true">${
            panel.icon ? panel.icon : `<span class="wp-rail-tab-dot">${escapeHtml(this.t(panel.label).slice(0, 1))}</span>`
          }</span>
          <span class="wp-rail-tab-tip" role="tooltip">${escapeHtml(this.t(panel.label))}</span>
        </button>`;
      })
      .join('');

    const tabs = this.must<HTMLElement>('#wp-rail-tabs');
    tabs.innerHTML = tabsHtml;

    const title = this.root.querySelector<HTMLElement>('#wp-panel-title');
    if (title) title.textContent = activePanel ? this.t(activePanel.label) : this.t('rail.title');
    const count = this.root.querySelector<HTMLElement>('#wp-frag-count');
    if (count) {
      count.textContent =
        activePanel?.id === 'library'
          ? this.t('片段数', { count: allFragments().length })
          : activePanel?.id === 'assets'
            ? `${this.Assets.length}`
            : activePanel?.id === 'elements'
              ? 'HTML'
              : '';
    }
    const libraryActive = activePanel?.id === 'library';
    const search = this.root.querySelector<HTMLInputElement>('#wp-search');
    if (search) search.hidden = !libraryActive;
    const paste = this.root.querySelector<HTMLElement>('#wp-rail-paste');
    if (paste) paste.hidden = !libraryActive;

    host.innerHTML = `
      ${activePanel ? `<section class="wp-rail-sec wp-rail-pane" data-panel="${escapeAttr(activePanel.id)}">${paneHtml}</section>` : ''}
      ${libraryActive ? this.slots.html('rail-group', this.slotContext('rail-group')) : ''}`;

    for (const { panelId, node } of pendingNodes) {
      const slotEl = host.querySelector<HTMLElement>(`[data-panel-custom="${cssEscape(panelId)}"]`);
      if (slotEl) {
        slotEl.append(node);
      }
    }
    if (libraryActive) this.mountSlot('rail-group', host);
    if (libraryActive && search?.value) this.applyFragFilter(search.value);
  }

  /** 素材库面板：上传 + 缩略图列表，点缩略图插图片，× 删除（被引用时拒删） */
  private assetsPanelHtml(): string {
    const assets = this.Assets.list();
    const tiles = assets
      .map((asset) => {
        const src = this.assetSrcById(asset.id);
        const usage = this.assetUsage(asset.id).count;
        const sizeKb = Math.max(1, Math.round(asset.bytes / 1024));
        const dims = asset.width && asset.height ? `${asset.width}×${asset.height}` : 'SVG';
        return `<div class="wp-asset" data-asset="${escapeAttr(asset.id)}" role="button" tabindex="0" title="${escapeAttr(
          this.t('点击插入图片')
        )}">
          <span class="wp-asset-thumb">${
            src
              ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(asset.alt)}" loading="lazy">`
              : `<span class="wp-asset-ph" aria-hidden="true">▧</span>`
          }</span>
          <span class="wp-asset-info">
            <span class="wp-asset-name">${escapeHtml(asset.fileName)}</span>
            <span class="wp-asset-meta">${dims} · ${sizeKb} KB${usage ? ` · ${this.t('引用数', { count: usage })}` : ''}</span>
          </span>
          <button class="wp-frag-del" type="button" data-asset-del="${escapeAttr(asset.id)}" aria-label="${escapeAttr(
            this.t('删除素材')
          )}" title="${escapeAttr(this.t('删除素材'))}">×</button>
        </div>`;
      })
      .join('');

    return `
      <div class="wp-rail-group">${this.t('素材库')} <span class="wp-chip">${assets.length}</span></div>
      <button class="wp-btn wp-btn--ghost wp-rail-add" type="button" id="wp-asset-upload">＋ ${this.t('上传图片')}</button>
      ${
        assets.length
          ? `<div class="wp-asset-grid">${tiles}</div>`
          : `<p class="wp-frag-empty">${this.t('还没有素材。上传一张图片，点缩略图即可插入画布。')}</p>`
      }`;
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
    if (panel.render) {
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
    const panel = panelManager.getPanel(panelId);
    const button = panelManager.getButton(panelId, buttonId);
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
    const category = blockManager.getCategory(id);
    if (!category) return;
    const open = !category.open;
    blockManager.setCategoryOpen(id, open);
    this.project.libraryOpen = { ...(this.project.libraryOpen ?? {}), [id]: open };
    this.persist();
    this.renderRail();
  }

  private applyFragFilter(raw: string): void {
    const keyword = raw.trim().toLowerCase();
    for (const card of this.root.querySelectorAll<HTMLElement>('[data-fragment]')) {
      const item = libraryItem(card.dataset.fragment!);
      const haystack = `${item?.searchText ?? ''} ${card.dataset.cat ?? ''}`.toLowerCase();
      const hit = !keyword || haystack.includes(keyword);
      card.style.display = hit ? '' : 'none';
    }
    // 分类标题与整段在小类无命中时一并收起，避免留下空壳；搜索时强制展开命中分类
    for (const label of this.root.querySelectorAll<HTMLElement>('[data-cat-label]')) {
      const category = label.dataset.catLabel!;
      const visible = [...this.root.querySelectorAll<HTMLElement>(`[data-cat="${category}"]`)].some((tile) => tile.style.display !== 'none');
      label.style.display = visible ? '' : 'none';
    }
    for (const section of this.root.querySelectorAll<HTMLElement>('.wp-rail-sec[data-filterable="1"]')) {
      const visible = [...section.querySelectorAll<HTMLElement>('[data-fragment]')].some((card) => card.style.display !== 'none');
      const toggle = section.querySelector<HTMLElement>('[data-cat-toggle]');
      const body = section.querySelector<HTMLElement>('.wp-rail-body');
      const category = toggle?.dataset.catToggle;
      const open = keyword ? visible : !!category && (blockManager.getCategory(category)?.open ?? true);
      section.hidden = keyword ? !visible : false;
      if (body) body.hidden = !open;
      if (toggle) toggle.setAttribute('aria-expanded', String(open && visible));
    }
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
    document.querySelector('.wp-modal-overlay')?.remove();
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
      document.body.append(overlay);
    });
  }

  private openPasteDialog(): void {
    if (this.runtimeMode === 'restricted') {
      this.toast(this.t('受限模式下不可用：Tailwind 运行时未生效'));
      return;
    }
    document.querySelector('.wp-modal-overlay')?.remove();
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
    document.body.append(overlay);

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

    document.querySelector('.wp-modal-overlay')?.remove();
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
    document.body.append(overlay);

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
  private renderPages(): void {
    const host = this.must<HTMLElement>('#wp-pages');
    const tabs = this.project.pages
      .map(
        (page) =>
          `<button class="wp-page-tab" type="button" role="tab" aria-selected="${page.id === this.page().id}" data-page="${page.id}">${escapeHtml(
            page.title || '未命名页面'
          )}<span class="wp-page-path">${escapeHtml(page.path)}</span></button>`
      )
      .join('');
    const add = `<button class="wp-page-add" type="button" id="wp-add-page" title="${escapeAttr(this.t('新增页面'))}">＋</button>`;
    host.innerHTML = tabs + add;

    for (const button of host.querySelectorAll<HTMLElement>('[data-page]')) {
      button.addEventListener('click', () => this.Pages.select(button.dataset.page!));
    }
    host.querySelector('#wp-add-page')?.addEventListener('click', () => this.addPage());
  }

  private selectPage(id: string): void {
    if (!this.project.pages.some((page) => page.id === id)) return;
    const previous = this.selectedPageId;
    this.selectedPageId = id;
    // 切页后旧页面上的选中节点不再有效
    this.selectedId = null;
    this.render();
    if (previous !== id) this.events.emit('editor:page-selected', { pageId: id, previous });
  }

  private addPage(): void {
    this.Pages.add();
  }

  private removePage(pageId: string): void {
    this.Pages.remove(pageId);
  }

  private updatePage(pageId: string, patch: Partial<Pick<Page, 'title' | 'path'>>): void {
    this.Pages.update(pageId, patch);
  }

  private navRow(item: NavItem, depth: number): string {
    const isGroup = item.href.trim() === '';
    return `<div class="wp-nav-row" data-nav="${item.id}">
      <div class="wp-nav-fields">
        <input class="wp-input" data-nav-label placeholder="${escapeAttr(this.t('标签'))}" value="${escapeAttr(item.label)}">
        <input class="wp-input" data-nav-href placeholder="${escapeAttr(this.t(depth === 0 ? '/ 或 https://…（留空=分组）' : '/page.html'))}" value="${escapeAttr(item.href)}">
        <button class="wp-icon-btn" type="button" data-nav-del aria-label="${escapeAttr(this.t('删除导航项'))}">×</button>
      </div>
      <div class="wp-nav-actions">
        ${depth === 0 ? `<button class="wp-btn wp-btn--ghost" type="button" data-nav-add-child>${this.t('＋ 子项')}</button>` : ''}
        ${isGroup ? `<span class="wp-chip">${this.t('分组')}</span>` : ''}
      </div>
      ${item.children.length ? `<div class="wp-nav-children">${item.children.map((child) => this.navRow(child, depth + 1)).join('')}</div>` : ''}
    </div>`;
  }

  private navEditorHtml(): string {
    const rows = this.project.nav.map((item) => this.navRow(item, 0)).join('');
    return `<details class="wp-section" ${this.project.nav.length ? '' : 'open'}><summary>${this.t('section.nav')} <span class="wp-chip">${this.t(
      '导航项数',
      { count: countNav(this.project.nav) }
    )}</span></summary><div class="wp-section-body">
      <div id="wp-nav-list" class="wp-nav-list">${rows || `<span class="wp-empty-hint">${this.t('还没有导航项，加一条试试。')}</span>`}</div>
      <button class="wp-btn" type="button" id="wp-nav-add">${this.t('＋ 新增导航项')}</button>
      <span class="wp-empty-hint">${this.t('导航是唯一真源：顶部导航、页脚、移动抽屉同时读它。')}</span>
    </div></details>`;
  }

  private bindNavEditor(): void {
    const list = this.inspector.querySelector('#wp-nav-list');
    if (!list) return;

    const findNav = (id: string): NavItem | null => {
      const visit = (items: NavItem[]): NavItem | null => {
        for (const item of items) {
          if (item.id === id) return item;
          const hit = visit(item.children);
          if (hit) return hit;
        }
        return null;
      };
      return visit(this.project.nav);
    };

    for (const row of list.querySelectorAll<HTMLElement>('[data-nav]')) {
      const id = row.dataset.nav!;
      const label = row.querySelector<HTMLInputElement>('[data-nav-label]');
      const href = row.querySelector<HTMLInputElement>('[data-nav-href]');
      label?.addEventListener('change', () => {
        if (!label.value.trim()) {
          this.toast('导航标签不能为空');
          label.value = findNav(id)?.label ?? '';
          return;
        }
        this.commitSnapshot('nav', () => {
          const item = findNav(id);
          if (item) item.label = label.value.trim();
        }, true);
      });
      href?.addEventListener('change', () => {
        this.commitSnapshot('nav', () => {
          const item = findNav(id);
          if (item) item.href = href.value.trim();
        }, true);
      });
      row.querySelector('[data-nav-del]')?.addEventListener('click', () => {
        this.commitSnapshot('nav', () => {
          const remove = (items: NavItem[]): NavItem[] =>
            items
              .filter((item) => item.id !== id)
              .map((item) => ({ ...item, children: remove(item.children) }));
          this.project.nav = remove(this.project.nav);
        });
      });
      row.querySelector('[data-nav-add-child]')?.addEventListener('click', () => {
        this.commitSnapshot('nav', () => {
          const item = findNav(id);
          if (!item) return;
          if (item.children.length >= 5) {
            this.toast('每组最多 5 个子项');
            return;
          }
          item.children.push({ id: newNavItemId(), label: '新子项', href: '/', children: [] });
        });
      });
    }

    this.inspector.querySelector('#wp-nav-add')?.addEventListener('click', () => {
      this.commitSnapshot('nav', () => {
        if (this.project.nav.length >= 8) {
          this.toast('导航项最多 8 条');
          return;
        }
        this.project.nav.push({ id: newNavItemId(), label: '新导航', href: '/', children: [] });
      });
    });
  }

  /** 样式集面板：本页规则 + 全局规则，可改选择器 / 改声明 / 删规则 / 新增 */
  private styleSetPanelHtml(): string {
    const page = this.page();
    const pageRules = page.styles ?? [];
    const globalRules = this.project.globalStyles ?? [];
    const row = (rule: StyleRule, scope: 'page' | 'global') => `
      <div class="wp-rule" data-rule-scope="${scope}" data-rule-id="${escapeAttr(rule.id)}">
        <div class="wp-rule-head">
          <input class="wp-input wp-rule-selector" data-rule-selector value="${escapeAttr(rule.selector)}" aria-label="${escapeAttr(this.t('选择器'))}">
          <button class="wp-icon-btn wp-icon-btn--danger" type="button" data-rule-del title="${escapeAttr(this.t('删除规则'))}">✕</button>
        </div>
        <textarea class="wp-textarea wp-rule-decls" data-rule-decls rows="3" spellcheck="false">${escapeHtml(
          declsToText(rule.decls)
        )}</textarea>
      </div>`;
    return `<details class="wp-section" open><summary>${this.t('section.styleSet')} · ${this.t('section.styleSetCount', { page: pageRules.length, global: globalRules.length })}</summary>
      <div class="wp-section-body">
        <p class="wp-empty-hint">${this.t('样式面板现在写规则（选择器 ')}<code>${this.t('.wp-n-&lt;节点&gt;')}</code>${this.t('），不再写节点内联。页面规则只影响本页，导出成 ')}<code>css/pages/…css</code>${this.t('；全局规则并进 ')}<code>css/site.css</code>。</p>
        ${
          pageRules.length ? `<div class="wp-rule-group-title">${this.t('本页规则')}</div>${pageRules.map((rule) => row(rule, 'page')).join('')}` : ''
        }
        ${
          globalRules.length ? `<div class="wp-rule-group-title">${this.t('全局规则')}</div>${globalRules.map((rule) => row(rule, 'global')).join('')}` : ''
        }
        <div class="wp-rule-add">
          <input class="wp-input" id="wp-rule-selector" placeholder="${escapeAttr(this.t('选择器，如 .hero / section > h1 / .wp-n-n_abc'))}" aria-label="${escapeAttr(this.t('新规则选择器'))}">
          <select class="wp-select" id="wp-rule-scope" aria-label="${escapeAttr(this.t('规则作用域'))}">
            <option value="page">${this.t('本页')}</option>
            <option value="global">${this.t('全局')}</option>
          </select>
          <textarea class="wp-textarea" id="wp-rule-decls" rows="2" spellcheck="false" placeholder="color: #0f766e;&#10;font-size: 1.25rem;"></textarea>
          <button class="wp-btn" type="button" id="wp-rule-add">${this.t('添加规则')}</button>
        </div>
      </div>
    </details>`;
  }

  private pageSettingsHtml(): string {
    const page = this.page();
    return `<details class="wp-section" open><summary>${this.t('section.pageSettings')}</summary><div class="wp-section-body">
      <label class="wp-field"><span>${this.t('page.title')}</span>
        <input class="wp-input" id="wp-page-title" value="${escapeAttr(page.title)}"></label>
      <label class="wp-field"><span>${this.t('page.path')}</span>
        <input class="wp-input" id="wp-page-path" value="${escapeAttr(page.path)}" placeholder="/about.html"></label>
      <div class="wp-row">
        <span class="wp-chip">${this.t('page.pages', { count: this.project.pages.length })}</span>
        ${
          this.project.pages.length > 1
            ? `<button class="wp-btn" type="button" id="wp-page-delete" style="color:#b91c1c">${this.t('page.delete')}</button>`
            : ''
        }
      </div>
      ${this.styleSetPanelHtml()}
      ${this.devicesPanelHtml()}
    </div></details>`;
  }

  /**
   * 设备管理器面板：列出内置种子与自定义设备（宽 / 高 / 媒体条件），
   * 自定义档可改宽高、删除；新增走“id + 标签 + 宽 + 高 + 媒体条件”一行表单。
   */
  private devicesPanelHtml(): string {
    const rows = deviceManager
      .getAll()
      .map((device) => {
        const cover = device.width > 0 ? `${device.width}${device.height ? `×${device.height}` : ''}` : '自适应';
        if (device.builtin) {
          return `<div class="wp-device-row"><span class="wp-device-name">${escapeHtml(device.label)}<code>${escapeHtml(
            device.id
          )}</code></span><span class="wp-device-cover">${escapeHtml(cover)}</span></div>`;
        }
        return `<div class="wp-device-row" data-device="${escapeAttr(device.id)}">
          <span class="wp-device-name">${escapeHtml(device.label)}<code>${escapeHtml(device.id)}</code></span>
          <input class="wp-input wp-device-width" type="number" min="0" step="1" value="${device.width}" title="${escapeAttr(
            this.t('宽度（px，0 = 自适应）')
          )}">
          <input class="wp-input wp-device-height" type="number" min="0" step="1" value="${device.height ?? 0}" title="${escapeAttr(
            this.t('高度（px，0 = 跟随内容）')
          )}">
          <button class="wp-icon-btn wp-icon-btn--danger" type="button" data-device-remove="${escapeAttr(
            device.id
          )}" aria-label="${escapeAttr(this.t('删除设备'))}">✕</button>
        </div>`;
      })
      .join('');
    return `<details class="wp-section"><summary>${this.t('设备管理器')}<span class="wp-chip">${deviceManager.getAll().length}</span></summary>
      <div class="wp-section-body">
        ${rows}
        <div class="wp-device-add">
          <input class="wp-input" id="wp-device-id" maxlength="12" placeholder="${escapeAttr(this.t('id，如 2xl'))}">
          <input class="wp-input" id="wp-device-label" maxlength="12" placeholder="${escapeAttr(this.t('标签'))}">
          <input class="wp-input" id="wp-device-width-new" type="number" min="0" step="1" placeholder="${escapeAttr(
            this.t('宽')
          )}">
          <input class="wp-input" id="wp-device-height-new" type="number" min="0" step="1" placeholder="${escapeAttr(
            this.t('高（可空）')
          )}">
          <input class="wp-input" id="wp-device-media" placeholder="${escapeAttr(this.t('媒体条件，如 (min-width: 1536px)'))}">
          <button class="wp-btn" type="button" id="wp-device-add">${this.t('添加')}</button>
        </div>
        <span class="wp-empty-hint">${this.t('自定义设备的宽高决定顶栏预览档；媒体条件为空时只当纯预览尺寸，不进隐藏档与导出媒体查询。')}</span>
      </div>
    </details>`;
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
    const colorKeys: Array<[string, string]> = [
      ['colors.primary', '主色'],
      ['colors.secondary', '辅色'],
      ['colors.accent', '强调'],
      ['colors.success', '成功'],
      ['colors.warning', '警告'],
      ['colors.error', '错误']
    ];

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

  private bindThemePanel(): void {
    // 套用方案：整份主题入一次撤销
    for (const button of this.inspector.querySelectorAll<HTMLElement>('[data-theme-preset]')) {
      button.addEventListener('click', () => {
        const id = button.dataset.themePreset ?? '';
        const preset = getPreset(id);
        if (!preset) return;
        this.commitTheme((theme) => applyPreset(theme, preset));
        this.renderInspector();
        this.toast(this.t('已套用「{name}」', { name: preset.name }));
      });
    }

    // 色彩模式：浅色 / 深色 / 跟随系统 / 页内切换
    for (const button of this.inspector.querySelectorAll<HTMLElement>('[data-theme-scheme]')) {
      button.addEventListener('click', () => {
        const scheme = button.dataset.themeScheme ?? '';
        if (scheme === this.theme().scheme) return;
        if (!SCHEMES.includes(scheme as ThemeScheme)) return;
        this.commitTheme((theme) => ({ ...theme, scheme: scheme as ThemeScheme }));
        // 选「页内切换」就顺手把按钮放上去，用户不用再找一次；已放过的只重渲染面板
        if (scheme === 'switch') this.previewDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        this.renderInspector();
        if (scheme === 'switch' && this.themeToggleIds().length === 0) this.placeThemeToggle();
      });
    }

    this.inspector.querySelector<HTMLElement>('#wp-place-toggle')?.addEventListener('click', () => {
      if (this.themeToggleIds().length > 0) {
        this.toast('页面上已有切换按钮，直接在画布上点它就能预览');
        return;
      }
      this.placeThemeToggle();
    });

    for (const control of this.inspector.querySelectorAll<HTMLElement>('[data-theme]')) {
      const path = control.dataset.theme ?? '';
      const kind = (control.dataset.themeKind ?? 'raw') as ThemeFieldKind;
      const fallback = control.dataset.themeFallback ?? '';
      control.addEventListener('change', () => {
        const raw = control instanceof HTMLInputElement || control instanceof HTMLSelectElement ? control.value : '';
        const next = sanitizeThemeField(kind, raw, fallback);
        this.commitTheme((theme) => setThemeValue(theme, path, next));
        this.syncThemeRow(path, next);
      });
    }

    // 取色器要实时跟手：`input` 每次拖动都触发，change 只在松手时触发
    for (const picker of this.inspector.querySelectorAll<HTMLInputElement>('[data-theme-pick]')) {
      const path = picker.dataset.themePick ?? '';
      picker.addEventListener('input', () => {
        this.commitTheme((theme) => setThemeValue(theme, path, picker.value));
        this.syncThemeRow(path, picker.value);
      });
    }

    for (const button of this.inspector.querySelectorAll<HTMLElement>('[data-theme-reset]')) {
      button.addEventListener('click', () => {
        const path = button.dataset.themeReset ?? '';
        const fallback = getThemeValue(DEFAULT_THEME, path);
        this.commitTheme((theme) => setThemeValue(theme, path, fallback));
        this.syncThemeRow(path, fallback);
      });
    }

    this.inspector.querySelector<HTMLElement>('#wp-theme-reset-all')?.addEventListener('click', () => {
      this.commitTheme(() => structuredClone(DEFAULT_THEME));
      this.renderInspector();
      this.toast('已恢复默认主题');
    });
  }

  /** 不重绘面板，只把同行控件与色卡对齐到新值——否则每改一项都会丢焦点 */
  private syncThemeRow(path: string, value: string): void {
    const preview = resolveColorPreview(this.theme(), value);
    for (const el of this.inspector.querySelectorAll<HTMLElement>(`[data-theme="${path}"], [data-theme-pick="${path}"]`)) {
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
        el.value = el.hasAttribute('data-theme-pick') ? hexColorOf(preview) : value;
      }
    }
    const swatch = this.inspector.querySelector<HTMLElement>(`[data-theme-swatch="${path}"] .wp-theme-chip`);
    if (swatch) swatch.style.background = preview;
    for (const row of this.inspector.querySelectorAll<HTMLElement>(`[data-theme="${path}"]`)) {
      row.closest('.wp-css-row')?.classList.toggle('is-set', value !== '');
    }
  }

  /** 读画布上该节点的计算值，用于"继承自父级 / 默认值"提示 */
  private computedStyleOf(nodeId: string, prop: string): string {    const el = this.canvas.querySelector<HTMLElement>(`[data-wp-id="${nodeId}"]`);
    if (!el) return '';
    const value = getComputedStyle(el).getPropertyValue(prop).trim();
    return value;
  }

  private cssRowHtml(node: ElementNode, field: CssField): string {
    const raw = this.cssValueOf(node, field.prop);
    const set = raw.trim() !== '';
    let placeholder = field.hint ?? '';
    if (field.inherited && !set) {
      const inherited = this.computedStyleOf(node.id, field.prop);
      if (inherited) placeholder = `继承 ${inherited}`;
    }
    // 控件由注册表决定：插件注册了 `shadow` / `spacing` 之类，字段里写 type 就能用上
    const control = this.styleControls.forField(field);
    const controlHtml = control.render({
      editor: this,
      field,
      nodeId: node.id,
      value: raw,
      set,
      placeholder,
      commit: (value, options) => this.commitCssValue(node.id, field.prop, value, options),
      preview: (value) => this.previewCssValue(node.id, field.prop, value),
      rerender: () => this.renderInspector()
    });
    return `<div class="wp-css-row ${set ? 'is-set' : ''}" data-css-prop="${escapeAttr(field.prop)}" data-css-control="${escapeAttr(
      control.id
    )}">
      <label class="wp-css-label" title="${escapeAttr(field.prop)}">${escapeHtml(this.t(field.label))}${
        field.inherited ? `<span class="wp-css-inherit" title="${escapeAttr(this.t('CSS 可继承属性'))}">↧</span>` : ''
      }</label>
      <span class="wp-css-controls">${controlHtml}
        <button class="wp-css-reset" type="button" data-css-reset="${field.prop}" title="${escapeAttr(this.t('清空（回到继承/默认）'))}" ${
          set ? '' : 'hidden'
        }>↺</button>
      </span>
    </div>`;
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

  /** 通用 CSS 属性面板：按分组折叠，已设置的自定义属性置顶 */
  /** 类名 token 面板：变体前缀照写，运行时识别不了的会标黄 */
  private classPanelHtml(node: ElementNode): string {
    const tokens = node.classList.map((token) => ({
      token,
      kind: classifyToken(token, (item) => ruleForClass(item, 'export') !== null)
    }));
    const chipHtml = tokens.length
      ? tokens
          .map(
            ({ token, kind }) => `<span class="wp-token" data-token="${escapeAttr(token)}" data-kind="${kind}"${
              kind === 'unknown' ? ` title="${escapeAttr(this.t('运行时未识别：不会生成任何样式'))}"` : ''
            }><code>${escapeHtml(token)}</code><button class="wp-token-x" type="button" data-token-remove="${escapeAttr(
              token
            )}" aria-label="${escapeAttr(this.t('移除类名'))} ${escapeAttr(token)}">✕</button></span>`
          )
          .join('')
      : `<span class="wp-empty-hint">${this.t('还没有类名，这个节点只用标签默认样式。')}</span>`;
    const unknown = tokens.filter((item) => item.kind === 'unknown').length;
    // 页面根容器的类名由导出固定（wp-page），改它没有意义，直接不给入口
    if (node.id === this.page().root.id) {
      return `<details class="wp-section"><summary>${this.t('section.classes')}<span class="wp-chip">${this.t('类名数', { count: tokens.length })}</span></summary>
        <div class="wp-section-body"><span class="wp-empty-hint">${this.t('页面根容器的类名固定为 ')}<code>wp-page</code>${this.t('，选中内部节点再编辑类名。')}</span></div>
      </details>`;
    }
    return `<details class="wp-section" open><summary>${this.t('section.classes')}<span class="wp-chip">${this.t('类名数', { count: tokens.length })}${
      unknown ? ` · ${unknown} 未识别` : ''
    }</span></summary>
      <div class="wp-section-body wp-class-panel">
        <div class="wp-token-list">${chipHtml}</div>
        <div class="wp-attr-add">
          <input class="wp-input" id="wp-class-input" ${this.runtimeMode === 'restricted' ? 'disabled' : ''} placeholder="md:p-6  hover:bg-teal-600  w-[calc(100%-2rem)]" aria-label="${escapeAttr(this.t('新增类名'))}">
          <button class="wp-btn" type="button" id="wp-class-add" ${this.runtimeMode === 'restricted' ? 'disabled' : ''}>${this.t('添加')}</button>
        </div>
        ${
          this.runtimeMode === 'restricted'
            ? `<span class="wp-empty-hint wp-conflict">${this.t('受限模式：新增类名不会生成 utility，已在输入框禁用；样式请用「CSS 属性」面板落覆盖类。')}</span>`
            : `<span class="wp-empty-hint">${this.t('一个输入可放多个（空格 / 逗号分隔）。变体照 Tailwind 写法：')}<code>hover:</code>${this.t(' 悬停、')}<code>md:</code> ≥640、<code>dark:</code>${this.t(' 深色；')}<code>wp-t-*</code>${this.t(' 是站点主题语义色。黄标 = 未识别，不会生效。')}</span>`
        }
      </div>
    </details>`;
  }

  private bindClassPanel(node: ElementNode): void {
    const input = this.inspector.querySelector<HTMLInputElement>('#wp-class-input');
    const add = () => {
      if (!input) return;
      const merged = mergeClassTokens(node.classList, input.value);
      if (merged.rejected.length > 0) {
        this.toast(`${merged.rejected[0].token}：${merged.rejected[0].reason}`);
      }
      if (merged.added.length === 0) {
        if (merged.rejected.length === 0 && input.value.trim()) this.toast('这些类名已经有了');
        return;
      }
      // 同组冲突（md:p-6 与 md:p-8、hover:bg-a 与 hover:bg-b）以后加的为准，并告知替换
      const kept: string[] = [];
      const replacedNotes: string[] = [];
      for (const token of merged.tokens) {
        const util = parseUtilityClass(token);
        const key = util ? groupKey(util) : null;
        if (key) {
          const index = kept.findIndex((item) => {
            const other = parseUtilityClass(item);
            return Boolean(other) && groupKey(other!) === key;
          });
          if (index >= 0) {
            const old = kept.splice(index, 1)[0];
            if (merged.added.includes(token)) replacedNotes.push(`${old} → ${token}`);
          }
        }
        kept.push(token);
      }
      this.updateNode(node.id, (clone) => {
        clone.classList = kept;
      });
      if (replacedNotes.length > 0) this.toast(this.t('同组已替换：{names}', { names: replacedNotes.join('、') }));
    };
    input?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        add();
      }
    });
    this.inspector.querySelector('#wp-class-add')?.addEventListener('click', add);

    for (const button of this.inspector.querySelectorAll<HTMLElement>('[data-token-remove]')) {
      button.addEventListener('click', () => {
        const token = button.dataset.tokenRemove!;
        this.updateNode(node.id, (clone) => {
          clone.classList = removeClassToken(clone.classList, token);
        });
      });
    }
  }

  private cssPanelHtml(node: ElementNode): string {
    const page = this.page();
    const ruleDecls = nodeRuleDeclMap(page.styles, this.project.globalStyles).get(node.id) ?? [];
    const inline = node.inlineStyle ?? {};
    const merged: Record<string, string> = {};
    for (const chunk of ruleDecls) {
      const index = chunk.indexOf(':');
      if (index > 0) merged[chunk.slice(0, index).trim()] = chunk.slice(index + 1).replace(/;\s*$/, '').trim();
    }
    for (const [prop, value] of Object.entries(inline)) if (!(prop in merged)) merged[prop] = value;
    const custom = Object.keys(merged).filter((prop) => !cssField(prop));
    const setCount = Object.keys(merged).length;
    const groups = CSS_GROUPS.map((group, index) => {
      const fields = CSS_FIELDS.filter((field) => field.group === group.id);
      const hasValue = fields.some((field) => this.cssValueOf(node, field.prop).trim() !== '');
      return `<details class="wp-css-group" ${hasValue || (index === 0 && setCount === 0) ? 'open' : ''}>
        <summary>${this.t(group.label)}${hasValue ? `<span class="wp-css-dot" title="${escapeAttr(this.t('本组有设置'))}"></span>` : ''}</summary>
        <div class="wp-css-body">${fields.map((field) => this.cssRowHtml(node, field)).join('')}</div>
      </details>`;
    }).join('');

    const customHtml = custom.length
      ? `<details class="wp-css-group" open><summary>${this.t('section.customProps')}<span class="wp-css-dot"></span></summary>
          <div class="wp-css-body">${custom
            .map(
              (prop) => `<div class="wp-css-row is-set">
                <label class="wp-css-label">${escapeHtml(prop)}</label>
                <span class="wp-css-controls">
                  <input class="wp-input wp-css-input" data-css="${escapeAttr(prop)}" value="${escapeAttr(merged[prop])}">
                  <button class="wp-css-reset" type="button" data-css-reset="${escapeAttr(prop)}" title="${escapeAttr(this.t('删除该属性'))}">↺</button>
                </span>
              </div>`
            )
            .join('')}</div></details>`
      : '';

    return `<details class="wp-section" open><summary>${this.t('section.css')}<span class="wp-chip">${this.t('section.cssCount', { count: setCount })}</span></summary>
      <div class="wp-section-body wp-css-panel">
        ${customHtml}
        ${groups}
        <div class="wp-attr-add">
          <input class="wp-input" id="wp-css-prop" placeholder="${escapeAttr(this.t('属性名，如 grid-template-columns'))}" aria-label="${escapeAttr(this.t('CSS 属性名'))}">
          <input class="wp-input" id="wp-css-value" placeholder="${escapeAttr(this.t('值，如 repeat(3, 1fr)'))}" aria-label="${escapeAttr(this.t('CSS 值'))}">
          <button class="wp-btn" type="button" id="wp-css-add">${this.t('添加')}</button>
        </div>
        <span class="wp-empty-hint">${this.t('取值就是 CSS 原生写法；清空即回到继承或默认。全部写进覆盖类，导出与画布同一份。')}</span>
      </div>
    </details>`;
  }

  private attrRowHtml(node: ElementNode, field: AttrField): string {
    const isField = field.prop === 'field';
    const raw = isField
      ? (node as unknown as Record<string, unknown>)[field.key]
      : node.attrs[field.key];
    const value = raw === undefined || raw === null ? '' : String(raw);
    const bindAttr = isField ? `data-field="${escapeAttr(field.key)}"` : `data-attr="${escapeAttr(field.key)}"`;
    if (field.type === 'boolean') {
      return `<label class="wp-attr-check"><input type="checkbox" ${bindAttr} ${raw !== undefined ? 'checked' : ''}> <span>${escapeHtml(
        this.t(field.label)
      )}</span></label>`;
    }
    if (field.type === 'select') {
      return `<div class="wp-css-row"><label class="wp-css-label">${escapeHtml(this.t(field.label))}</label>
        <span class="wp-css-controls"><select class="wp-select wp-css-input" ${bindAttr}>
          <option value="">${this.t('默认')}</option>
          ${(field.options ?? [])
            .map((option) => `<option value="${escapeAttr(option)}" ${value === option ? 'selected' : ''}>${escapeHtml(option)}</option>`)
            .join('')}
        </select></span></div>`;
    }
    const type = field.type === 'number' ? 'number' : 'text';
    return `<div class="wp-css-row"><label class="wp-css-label">${escapeHtml(this.t(field.label))}</label>
      <span class="wp-css-controls"><input class="wp-input wp-css-input" type="${type}" ${bindAttr} value="${escapeAttr(
        value
      )}" placeholder="${escapeAttr(field.hint ?? '')}"></span></div>`;
  }

  /** 标签专有属性面板：按类目分组（内容 / 无障碍 / 媒体 / 交互），未列入的走"其他属性" */
  private attrsPanelHtml(node: ElementNode): string {
    const fields = attrFieldsFor(node.tag);
    const known = new Set(fields.map((field) => (field.prop === 'field' ? `field:${field.key}` : field.key)));
    const extra = Object.keys(node.attrs).filter((key) => !known.has(key));
    const extraHtml = extra.length
      ? `<details class="wp-css-group"><summary>${this.t('section.otherProps')}<span class="wp-css-dot"></span></summary><div class="wp-css-body">${extra
          .map(
            (key) => `<div class="wp-css-row is-set"><label class="wp-css-label">${escapeHtml(key)}</label>
              <span class="wp-css-controls">
                <input class="wp-input wp-css-input" data-attr="${escapeAttr(key)}" value="${escapeAttr(node.attrs[key] ?? '')}">
                <button class="wp-css-reset" type="button" data-attr-reset="${escapeAttr(key)}" title="${escapeAttr(this.t('删除该属性'))}">↺</button>
              </span></div>`
          )
          .join('')}</div></details>`
      : '';

    const groups = groupTraits(fields)
      .map(
        (group) => `<div class="wp-attr-group"><div class="wp-attr-group-title">${escapeHtml(group.category)}</div>
          ${group.fields.map((field) => this.attrRowHtml(node, field)).join('')}</div>`
      )
      .join('');

    return `<details class="wp-section"><summary>${this.t('section.attrs')} · &lt;${escapeHtml(node.tag)}&gt;<span class="wp-chip">${
      Object.keys(node.attrs).length
    }</span></summary>
      <div class="wp-section-body wp-css-panel">
        ${groups}
        ${extraHtml}
        <div class="wp-attr-add">
          <input class="wp-input" id="wp-attr-key" placeholder="${escapeAttr(this.t('属性名，如 aria-label'))}" aria-label="${escapeAttr(this.t('属性名'))}">
          <input class="wp-input" id="wp-attr-value" placeholder="${escapeAttr(this.t('值'))}" aria-label="${escapeAttr(this.t('属性值'))}">
          <button class="wp-btn" type="button" id="wp-attr-add">${this.t('添加')}</button>
        </div>
      </div>
    </details>`;
  }

  /** 元素只有一个文本子节点时，直接编辑文字（文本节点本身不占画布 DOM，无法点选） */
  private textPanelHtml(node: ElementNode): string {
    const children = node.children ?? [];
    if (children.length !== 1 || children[0].kind !== 'text') return '';
    const child = children[0];
    return `<details class="wp-section" open><summary>${this.t('section.text')}</summary><div class="wp-section-body">
      <textarea class="wp-textarea" rows="3" data-text-node="${child.id}">${escapeHtml(child.text)}</textarea>
    </div></details>`;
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
    const tab = (id: string, label: string, hint: string, disabled = false) => `
      <button class="wp-insp-tab" type="button" role="tab" data-insp-tab="${escapeAttr(id)}"
        aria-selected="${this.inspectorTab === id}" aria-label="${escapeAttr(label)}" ${disabled ? 'disabled' : ''}
        title="${escapeAttr(hint)}">${escapeHtml(label)}</button>`;
    const pluginTabs = this.slots
      .tabItems()
      .map((item) =>
        tab(`plugin:${item.id}`, item.tab!.label, item.tab!.title ?? item.tab!.label, Boolean(item.tab!.needsSelection) && !hasElement)
      )
      .join('');
    return `<div class="wp-insp-tabs" role="tablist" aria-label="${escapeAttr(this.t('tabs.aria'))}">
      ${tab('page', this.t('tabs.page'), this.t('tabHints.page'))}
      ${tab('theme', this.t('tabs.theme'), this.t('tabHints.theme'))}
      ${tab('element', this.t('tabs.element'), this.t('tabHints.element'), !hasElement)}
      ${pluginTabs}
    </div>`;
  }

  private bindInspectorTabs(hasElement: boolean): void {
    for (const button of this.inspector.querySelectorAll<HTMLButtonElement>('[data-insp-tab]')) {
      button.addEventListener('click', () => {
        const next = button.dataset.inspTab ?? '';
        if (next === 'element' && !hasElement) return;
        const pluginTab = this.slots.tabItems().find((item) => `plugin:${item.id}` === next);
        if (next !== 'page' && next !== 'theme' && next !== 'element' && !pluginTab) return;
        if (pluginTab?.tab?.needsSelection && !hasElement) return;
        if (this.inspectorTab === next) return;
        this.inspectorTab = next;
        this.renderInspector();
      });
    }
  }

  private renderInspector(): void {
    this.unmountSlot('inspector-tab');
    const picked = this.selectedId ? this.nodeOf(this.selectedId) : null;
    const element = picked && picked.kind === 'element' ? picked : null;
    // 选中对象变了才自动切页签；手动切到“页面设置 / 站点主题”后，重绘不会把人弹回元素页
    if (this.selectedId !== this.lastInspectedId) {
      if (this.inspectorTab === 'page' || this.inspectorTab === 'element') {
        this.inspectorTab = this.selectedId ? 'element' : 'page';
      }
      this.lastInspectedId = this.selectedId;
    }

    // 插件页签优先：它自己决定渲染什么，app 只负责外壳与页签按钮
    const pluginTab = this.slots.tabItems().find((item) => `plugin:${item.id}` === this.inspectorTab);
    if (pluginTab?.tab) {
      if (pluginTab.tab.needsSelection && !element) {
        this.inspectorTab = element ? 'element' : 'page';
      } else {
        this.inspector.innerHTML = `
          <div class="wp-inspector-head">
            <h2 class="wp-inspector-title">${escapeHtml(pluginTab.tab.label)}</h2>
            <p class="wp-inspector-sub">${element ? `当前选中 &lt;${escapeHtml(element.tag)}&gt;` : '未选中节点'}</p>
          </div>
          ${this.inspectorTabsHtml(Boolean(element))}
          <div class="wp-insp-plugin-body" id="wp-insp-plugin-body">
            <span class="wp-slot-item" data-slot-item="${escapeAttr(pluginTab.id)}" style="display:contents">${pluginTab.tab.body(
              this.slotContext('inspector-tab')
            )}</span>
          </div>`;
        this.bindInspectorTabs(Boolean(element));
        this.mountSlot('inspector-tab', this.inspector.querySelector<HTMLElement>('#wp-insp-plugin-body'));
        return;
      }
    }

    if (this.inspectorTab === 'theme') {
      this.inspector.innerHTML = `
        <div class="wp-inspector-head">
          <h2 class="wp-inspector-title">${this.t('站点主题')}</h2>
          <p class="wp-inspector-sub">${this.t('全局默认值 · 不影响已设类名的节点')}</p>
        </div>
        ${this.inspectorTabsHtml(Boolean(element))}
        <div class="wp-insp-theme">${this.themePanelHtml()}</div>`;
      this.bindInspectorTabs(Boolean(element));
      this.bindThemePanel();
      return;
    }

    if (!element || this.inspectorTab === 'page') {
      this.inspector.innerHTML = `
        <div class="wp-inspector-head">
          <h2 class="wp-inspector-title">${this.t('检查器')}</h2>
          <p class="wp-inspector-sub">${
            element ? `当前选中 &lt;${escapeHtml(element.tag)}&gt;` : '未选中节点'
          }</p>
        </div>
        ${this.inspectorTabsHtml(Boolean(element))}
        ${this.pageSettingsHtml()}
        ${this.navEditorHtml()}
        <p class="wp-empty-hint">${this.t('在画布上点选一个节点，或从左侧拖入片段。提示：按住 Alt 拖动画布节点可以调整顺序。')}</p>`;
      this.bindInspectorTabs(Boolean(element));
      this.bindPageSettings();
      this.bindNavEditor();
      return;
    }

    const node = element;
    const fragment = node.fragment ? getFragment(node.fragment.id) : null;
    const intent = node.intent ?? {};

    const paramsHtml = fragment
      ? fragment.params
          .map((spec) => {
            const value = node.props?.[spec.key];
            if (spec.type === 'boolean') {
              return `<label class="wp-field"><span>${spec.label}</span>
                <input type="checkbox" data-prop="${spec.key}" ${value ? 'checked' : ''}></label>`;
            }
            if (spec.type === 'richText') {
              return `<label class="wp-field"><span>${spec.label}</span>
                <textarea class="wp-textarea" data-prop="${spec.key}">${escapeHtml(String(value ?? ''))}</textarea></label>`;
            }
            if (spec.type === 'number') {
              return `<label class="wp-field"><span>${spec.label}</span>
                <input class="wp-input" type="number" data-prop="${spec.key}" min="${spec.min ?? 0}" max="${spec.max ?? 99}" value="${Number(value ?? 0)}"></label>`;
            }
            return `<label class="wp-field"><span>${spec.label}</span>
              <input class="wp-input" type="text" data-prop="${spec.key}" maxlength="${spec.maxLength ?? 120}" value="${escapeAttr(String(value ?? ''))}"></label>`;
          })
          .join('')
      : '';

    const slotHtml = fragment?.slots.length
      ? fragment.slots
          .map((spec) => {
            const used = (node.slots?.[spec.name] ?? []).length;
            return `<div class="wp-row"><span class="wp-chip ${used ? '' : 'wp-chip--warn'}">${spec.label} · ${used}/${spec.maxItems}</span></div>`;
          })
          .join('')
      : '';

    const spacingSelect = (key: keyof StyleIntent, label: string) => `
      <label class="wp-field"><span>${label}</span>
        <select class="wp-select" data-intent="${key}">
          <option value="">${this.t('默认')}</option>
          ${SPACING_OPTIONS.map(
            (option) => `<option value="${option.value}" ${intent[key] === option.value ? 'selected' : ''}>${option.label}</option>`
          ).join('')}
        </select></label>`;

    const asset = node.assetId ? this.project.assets[node.assetId] : null;

    this.inspector.innerHTML = `
      <div class="wp-inspector-head">
        <div class="wp-inspector-head-row">
          <h2 class="wp-inspector-title">&lt;${escapeHtml(node.tag)}&gt;</h2>
          <div class="wp-node-actions">
            <button class="wp-icon-btn" type="button" data-node-action="up" title="${escapeAttr(this.t('上移'))}" aria-label="${escapeAttr(this.t('上移'))}">↑</button>
            <button class="wp-icon-btn" type="button" data-node-action="down" title="${escapeAttr(this.t('下移'))}" aria-label="${escapeAttr(this.t('下移'))}">↓</button>
            <button class="wp-icon-btn" type="button" data-node-action="duplicate" title="${escapeAttr(this.t('复制节点'))}" aria-label="${escapeAttr(this.t('复制节点'))}">⧉</button>
            <button class="wp-icon-btn wp-icon-btn--danger" type="button" data-node-action="delete" title="${escapeAttr(this.t('删除节点'))}" aria-label="${escapeAttr(this.t('删除节点'))}">✕</button>
          </div>
        </div>
        <p class="wp-inspector-sub">${
          node.sourceFragmentId ? `来自 ${escapeHtml(getFragment(node.sourceFragmentId)?.name ?? node.sourceFragmentId)} · ` : ''
        }${node.id}</p>
      </div>

      ${node.deinteracted ? this.deinteractedNoticeHtml(node) : ''}

      ${this.inspectorTabsHtml(true)}

      <details class="wp-section" open><summary>${this.t('section.layers')}</summary>
        <div class="wp-section-body">
          <label class="wp-field"><span>${this.t('图层名')}</span>
            <input class="wp-input" id="wp-layer-name" maxlength="24" value="${escapeAttr(node.name ?? '')}" placeholder="${escapeAttr(
              node.tag
            )}"></label>
          <label class="wp-attr-check"><input type="checkbox" id="wp-layer-locked" ${
            node.locked ? 'checked' : ''
          }> <span>${this.t('锁定（画布上不可点选）')}</span></label>
          <label class="wp-attr-check"><input type="checkbox" id="wp-layer-visible" ${
            node.visible === false ? '' : 'checked'
          }> <span>${this.t('可见（关掉后导出为 hidden）')}</span></label>
        </div>
      </details>

      ${
        fragment
          ? `<details class="wp-section" open><summary>${this.t('section.fragmentParams')}</summary><div class="wp-section-body">${paramsHtml || `<span class="wp-empty-hint">${this.t('section.fragmentEmpty')}</span>`}${slotHtml}</div></details>`
          : ''
      }

      ${this.classPanelHtml(node)}
      ${this.cssPanelHtml(node)}
      ${this.attrsPanelHtml(node)}
      ${this.textPanelHtml(node)}

      ${
        fragment
          ? ''
          : `<details class="wp-section"><summary>${this.t('section.responsiveHidden')}${
              node.hidden?.length ? ` · ${node.hidden.map(bpLabel).join(' / ')}` : ''
            }</summary><div class="wp-section-body">
              <div class="wp-bp-grid">
                ${deviceManager.breakpoints().map(
                  (device) => `<label class="wp-bp-item"><input type="checkbox" data-hidden="${escapeAttr(device.id)}" ${
                    node.hidden?.includes(device.id) ? 'checked' : ''
                  }><span>${escapeHtml(`${device.label} ${device.width}`)}</span></label>`
                ).join('')}
              </div>
              <span class="wp-empty-hint">勾选后在对应档隐藏：${deviceManager
                .breakpoints()
                .map((device) => `${escapeHtml(device.id)} ${escapeHtml(device.range)}`)
                .join(' · ')}。画布切到该档即可预览，“自适应”档显示全部节点。</span>
              ${
                classHiddenBps(node).length > 0
                  ? `<span class="wp-empty-hint wp-conflict">类名里已有 ${classHiddenBps(node)
                      .map((bp) => `${bp}:hidden`)
                      .join('、')}：两套机制同时生效时由层序决定（site.css 在 utilities.css 之后）。</span>`
                  : ''
              }
            </div></details>`
      }

      <details class="wp-section"><summary>${this.t('section.quickStyle')}</summary><div class="wp-section-body">
        ${spacingSelect('paddingY', '上下内边距')}
        ${spacingSelect('paddingX', '左右内边距')}
        ${spacingSelect('marginY', '上下外边距')}
        ${spacingSelect('gap', '子项间距')}
        ${spacingSelect('radius', '圆角')}
        <label class="wp-field"><span>${this.t('文字对齐')}</span>
          <select class="wp-select" data-intent="textAlign">
            <option value="">${this.t('默认')}</option>
            <option value="left" ${intent.textAlign === 'left' ? 'selected' : ''}>${this.t('左')}</option>
            <option value="center" ${intent.textAlign === 'center' ? 'selected' : ''}>${this.t('居中')}</option>
            <option value="right" ${intent.textAlign === 'right' ? 'selected' : ''}>${this.t('右')}</option>
          </select></label>
        <label class="wp-field"><span>${this.t('文字颜色')}</span>
          <input class="wp-input" type="color" data-intent-color="textColor" value="${intent.textColor ?? '#134e4a'}"></label>
        <label class="wp-field"><span>${this.t('背景颜色')}</span>
          <input class="wp-input" type="color" data-intent-color="background" value="${
            intent.background && intent.background.type === 'color' ? intent.background.value : '#ffffff'
          }"></label>
        <div class="wp-swatches">
          ${SWATCHES.map((color) => `<button class="wp-swatch" type="button" data-swatch="${color}" style="background:${color}" aria-label="${escapeAttr(this.t('使用 ${color}'))}"></button>`).join('')}
        </div>
        <span class="wp-empty-hint">${this.t('间距与圆角在 Tailwind 节点上改写 utility 类，其余落覆盖类；颜色一律覆盖类。')}</span>
      </div></details>

      ${
        asset
          ? `<details class="wp-section" open><summary>${this.t('section.image')}</summary><div class="wp-section-body">
              <label class="wp-field"><span>${this.t('替代文本（alt）')}</span>
                <input class="wp-input" id="wp-alt" value="${escapeAttr(asset.alt)}"></label>
              <div class="wp-row">
                <button class="wp-btn" type="button" id="wp-alt-ok">${this.t('标记已确认')}</button>
                <button class="wp-btn" type="button" id="wp-alt-deco">${this.t('装饰性')}</button>
              </div>
              <span class="wp-chip ${asset.altStatus === 'pending' ? 'wp-chip--error' : ''}">alt：${asset.altStatus}</span>
              <span class="wp-chip">${asset.width}×${asset.height} · ${Math.round(asset.bytes / 1024)}KB</span>
            </div></details>`
          : ''
      }

      <details class="wp-section"><summary>${this.t('section.motion')}${node.anim ? ` · ${node.anim.preset}` : ''}</summary><div class="wp-section-body">
        <label class="wp-field"><span>${this.t('预设')}</span>
          <select class="wp-select" data-anim="preset">
            <option value="">${this.t('无')}</option>
            ${MOTION_PRESETS.map(
              (preset) => `<option value="${preset.value}" ${node.anim?.preset === preset.value ? 'selected' : ''}>${preset.label}</option>`
            ).join('')}
          </select></label>
        ${
          node.anim
            ? `<label class="wp-field"><span>${this.t('触发')}</span>
                <select class="wp-select" data-anim="trigger">
                  ${MOTION_TRIGGERS.map(
                    (trigger) => `<option value="${trigger.value}" ${node.anim?.trigger === trigger.value ? 'selected' : ''}>${trigger.label}</option>`
                  ).join('')}
                </select></label>
              <div class="wp-row">
                <label class="wp-field"><span>${this.t('延迟 (ms)')}</span>
                  <input class="wp-input" type="number" min="0" max="2000" step="50" data-anim="delayMs" value="${node.anim.delayMs}"></label>
                <label class="wp-field"><span>${this.t('时长 (ms)')}</span>
                  <input class="wp-input" type="number" min="200" max="1200" step="50" data-anim="durationMs" value="${node.anim.durationMs}"></label>
              </div>
              <label class="wp-field"><span>${this.t('缓动')}</span>
                <select class="wp-select" data-anim="easing">
                  ${MOTION_EASINGS.map(
                    (easing) => `<option value="${easing.value}" ${node.anim?.easing === easing.value ? 'selected' : ''}>${easing.label}</option>`
                  ).join('')}
                </select></label>
              <label class="wp-field" ${node.anim.trigger === 'load' ? 'hidden' : ''}><span>${this.t('只播一次')}</span>
                <input type="checkbox" data-anim="once" ${node.anim.trigger !== 'load' && node.anim.once ? 'checked' : ''}></label>
              <span class="wp-empty-hint">${this.t('只在导出的站点里生效；画布保持静态终态，几何指纹不受影响。')}</span>`
            : `<span class="wp-empty-hint">${this.t('选择预设后出现触发方式与时长。')}</span>`
        }
      </div></details>

      <details class="wp-section"><summary>${this.t('section.more')}</summary><div class="wp-section-body">
        <div class="wp-row">
          ${node.tag === 'img' || this.resolveImageTarget(node.id) ? `<button class="wp-btn" type="button" data-action="replace-image">${this.t('更换图片')}</button>` : ''}
          ${this.config.features.saveFragment ? `<button class="wp-btn" type="button" data-action="save-fragment">${this.t('另存为片段')}</button>` : ''}
        </div>
        <span class="wp-empty-hint">${this.t('插入图片：在左侧「素材库」点选图片，会插到选中节点内部；选中图片节点时则直接替换它。')}</span>
        <span class="wp-empty-hint">${this.t('“另存为片段”会把当前节点连同整棵子树收进自建片段库（样式转成内联、导航保留占位），下次可整块复用。')}</span>
        <span class="wp-empty-hint">${this.t('上移、下移、复制、删除在画布选中节点右上角的悬浮工具条上，也可以按 Delete 键删除。')}</span>
      </div></details>
      <p class="wp-empty-hint">${this.t('站点导航在「页面设置」页签里维护。')}</p>`;

    this.bindInspectorTabs(true);
    this.bindInspector(node, fragment);
  }

  /** 把设备管理器里的自定义档同步进工程（随 .wp.json 走，重开后顶栏仍在） */
  private syncCustomDevices(): void {
    const custom = deviceManager.getAll().filter((device) => !device.builtin);
    if (custom.length > 0) this.project.customDevices = custom;
    else delete this.project.customDevices;
    this.persist();
  }

  /** 设备面板：改自定义档宽高、删除、新增（新增后可立刻在顶栏切过去） */
  private bindDevicePanel(): void {
    for (const row of this.inspector.querySelectorAll<HTMLElement>('.wp-device-row[data-device]')) {
      const id = row.dataset.device!;
      const widthInput = row.querySelector<HTMLInputElement>('.wp-device-width');
      const heightInput = row.querySelector<HTMLInputElement>('.wp-device-height');
      const write = () => {
        deviceManager.update(id, {
          width: Math.max(0, Number(widthInput?.value ?? 0)),
          height: Math.max(0, Number(heightInput?.value ?? 0))
        });
        this.syncCustomDevices();
      };
      widthInput?.addEventListener('change', write);
      heightInput?.addEventListener('change', write);
      row.querySelector('[data-device-remove]')?.addEventListener('click', () => {
        if (!deviceManager.remove(id)) {
          this.toast(this.t('内置设备不能删除'));
          return;
        }
        this.syncCustomDevices();
        if (this.viewportId === id) this.selectViewport('auto');
      });
    }

    this.inspector.querySelector('#wp-device-add')?.addEventListener('click', () => {
      const idInput = this.inspector.querySelector<HTMLInputElement>('#wp-device-id');
      const labelInput = this.inspector.querySelector<HTMLInputElement>('#wp-device-label');
      const widthInput = this.inspector.querySelector<HTMLInputElement>('#wp-device-width-new');
      const heightInput = this.inspector.querySelector<HTMLInputElement>('#wp-device-height-new');
      const mediaInput = this.inspector.querySelector<HTMLInputElement>('#wp-device-media');
      if (!idInput || !widthInput) return;
      const id = idInput.value.trim().toLowerCase();
      if (!/^[a-z][a-z0-9-]*$/.test(id)) {
        this.toast(this.t('设备 id 只能用小写字母 / 数字 / 连字符，且以字母开头'));
        return;
      }
      if (deviceManager.get(id)) {
        this.toast(this.t('设备 id 已存在'));
        return;
      }
      const width = Math.max(0, Number(widthInput.value || 0));
      const height = Math.max(0, Number(heightInput?.value || 0));
      const media = mediaInput?.value.trim() ?? '';
      deviceManager.add({
        id,
        label: labelInput?.value.trim() || id,
        width,
        height: height > 0 ? height : undefined,
        media,
        range: media ? `${width}px` : this.t('仅预览')
      });
      this.syncCustomDevices();
      this.selectViewport(id);
    });
  }

  private bindPageSettings(): void {
    const title = this.inspector.querySelector<HTMLInputElement>('#wp-page-title');
    const path = this.inspector.querySelector<HTMLInputElement>('#wp-page-path');
    const pageId = this.page().id;
    title?.addEventListener('change', () => {
      this.updatePage(pageId, { title: title.value.trim() || '未命名页面' });
    });
    path?.addEventListener('change', () => {
      const value = path.value.trim();
      const normalized = value === '' ? pageId && this.page().path : value.startsWith('/') ? value : `/${value}`;
      this.updatePage(pageId, { path: normalized });
    });
    this.inspector.querySelector('#wp-page-delete')?.addEventListener('click', () => this.removePage(pageId));
    this.bindDevicePanel();

    // ---- 样式集：改选择器 / 改声明 / 删规则 / 新增 ----
    const listOf = (scope: string): StyleRule[] =>
      scope === 'global' ? [...(this.project.globalStyles ?? [])] : [...(this.page().styles ?? [])];
    const writeList = (scope: string, list: StyleRule[]) => {
      this.commitStyles('编辑样式集', scope === 'global' ? { global: list } : { page: list });
    };

    for (const row of this.inspector.querySelectorAll<HTMLElement>('.wp-rule')) {
      const scope = row.dataset.ruleScope ?? 'page';
      const ruleId = row.dataset.ruleId ?? '';
      const selectorInput = row.querySelector<HTMLInputElement>('[data-rule-selector]');
      const declsArea = row.querySelector<HTMLTextAreaElement>('[data-rule-decls]');
      selectorInput?.addEventListener('change', () => {
        const next = selectorInput.value.trim();
        if (!isValidSelector(next)) {
          this.toast('选择器不合法：只允许常规选择器字符，不能含 {} ; < > 或 @ 规则');
          selectorInput.value = listOf(scope).find((rule) => rule.id === ruleId)?.selector ?? '';
          return;
        }
        const clash = listOf(scope).some((rule) => rule.id !== ruleId && rule.selector.trim() === next);
        if (clash) {
          this.toast('同作用域里已有同名选择器，先改或删那条');
          return;
        }
        writeList(
          scope,
          listOf(scope).map((rule) => (rule.id === ruleId ? { ...rule, selector: next, id: ruleIdOf(next) } : rule))
        );
      });
      declsArea?.addEventListener('change', () => {
        let decls: Record<string, string>;
        try {
          decls = parseDecls(declsArea.value);
        } catch (error) {
          this.toast(error instanceof Error ? error.message : String(error));
          return;
        }
        const list = listOf(scope).map((rule) => (rule.id === ruleId ? { ...rule, decls } : rule));
        if (!Object.keys(decls).length) {
          writeList(scope, listOf(scope).filter((rule) => rule.id !== ruleId));
          return;
        }
        writeList(scope, list);
      });
      row.querySelector('[data-rule-del]')?.addEventListener('click', () => {
        writeList(scope, listOf(scope).filter((rule) => rule.id !== ruleId));
      });
    }

    this.inspector.querySelector('#wp-rule-add')?.addEventListener('click', () => {
      const selectorInput = this.inspector.querySelector<HTMLInputElement>('#wp-rule-selector');
      const scopeSelect = this.inspector.querySelector<HTMLSelectElement>('#wp-rule-scope');
      const declsArea = this.inspector.querySelector<HTMLTextAreaElement>('#wp-rule-decls');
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
      const scope = scopeSelect?.value === 'global' ? 'global' : 'page';
      // 同选择器覆盖：先剔掉旧的，再追加新规则
      const base = listOf(scope).filter((rule) => rule.selector.trim() !== selector);
      const rule: StyleRule = { id: ruleIdOf(selector), selector, decls };
      writeList(scope, [...base, rule]);
      this.toast(this.t('已添加到{scope}样式集', { scope: scope === 'global' ? this.t('全局') : this.t('本页') }));
    });
  }

  /** 样式（CSS 原生属性）/ 标签属性 / 文本内容三块面板的交互 */
  private bindStyleEditor(node: ElementNode): void {
    const markRow = (control: HTMLElement, set: boolean) => {
      const row = control.closest<HTMLElement>('.wp-css-row');
      row?.classList.toggle('is-set', set);
      const reset = row?.querySelector<HTMLElement>('[data-css-reset]');
      if (reset) reset.hidden = !set;
    };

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

    // 1) 自定义控件：给了 bind 就完全接管这一行（面板不认识它的内部结构）
    for (const row of this.inspector.querySelectorAll<HTMLElement>('.wp-css-row[data-css-prop]')) {
      const prop = row.dataset.cssProp!;
      const field: CssField = cssField(prop) ?? { prop, label: prop, group: 'layout', type: 'text' };
      const control = this.styleControls.forField(field);
      if (!control.bind) continue;
      const raw = node.inlineStyle?.[prop] ?? '';
      control.bind(row, {
        editor: this,
        field,
        nodeId: node.id,
        value: raw,
        set: raw.trim() !== '',
        placeholder: field.hint ?? '',
        commit: (value, options) => {
          this.commitCssValue(node.id, prop, value, options);
          markRow(row, value !== null && String(value).trim() !== '');
        },
        preview: (value) => {
          this.previewCssValue(node.id, prop, value);
          markRow(row, value !== null && String(value).trim() !== '');
        },
        rerender: () => this.renderInspector()
      });
      row.dataset.cssBound = '1';
    }

    // 2) 通用文本 / 数字 / 下拉 / 颜色：输入即预览，change 即提交（同属性连续输入合成一步撤销）
    for (const control of this.inspector.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-css]')) {
      if (control.closest<HTMLElement>('.wp-css-row')?.dataset.cssBound === '1') continue;
      const prop = control.dataset.css!;
      const apply = (commit: boolean) => {
        const value = control.value.trim();
        if (value !== '' && !isValidCssValue(prop, value)) {
          control.classList.add('is-invalid');
          if (commit) this.toast(this.t('「{value}」不是 {prop} 的合法取值', { value, prop }));
          return false;
        }
        control.classList.remove('is-invalid');
        markRow(control, value !== '');
        if (commit) {
          this.commitCssValue(node.id, prop, value === '' ? null : value);
          return true;
        }
        this.previewCssValue(node.id, prop, value === '' ? null : value);
        return true;
      };
      control.addEventListener('input', () => apply(false));
      control.addEventListener('change', () => {
        apply(true);
      });
    }

    for (const picker of this.inspector.querySelectorAll<HTMLInputElement>('[data-css-pick]')) {
      if (picker.closest<HTMLElement>('.wp-css-row')?.dataset.cssBound === '1') continue;
      const prop = picker.dataset.cssPick!;
      picker.addEventListener('input', () => {
        this.commitCssValue(node.id, prop, picker.value);
      });
    }

    for (const button of this.inspector.querySelectorAll<HTMLElement>('[data-css-reset]')) {
      button.addEventListener('click', () => {
        const prop = button.dataset.cssReset!;
        this.commitCssValue(node.id, prop, null);
        this.renderInspector();
      });
    }

    const cssAdd = this.inspector.querySelector<HTMLElement>('#wp-css-add');
    if (cssAdd) {
      const propInput = this.inspector.querySelector<HTMLInputElement>('#wp-css-prop')!;
      const valueInput = this.inspector.querySelector<HTMLInputElement>('#wp-css-value')!;
      cssAdd.addEventListener('click', () => {
        const prop = propInput.value.trim().toLowerCase();
        const value = valueInput.value.trim();
        if (!prop) return this.toast('先填属性名');
        if (!isKnownCssProp(prop)) return this.toast('该属性不在白名单：可用 schema 内属性或 --自定义属性');
        if (!isValidCssValue(prop, value)) return this.toast(this.t('「{value}」不是合法 CSS 值', { value }));
        this.commitCssValue(node.id, prop, value);
        this.renderInspector();
      });
    }

    for (const control of this.inspector.querySelectorAll<HTMLElement>('[data-attr]')) {
      const key = control.dataset.attr!;
      control.addEventListener('change', () => {
        this.updateNode(node.id, (clone) => {
          const next = { ...clone.attrs };
          if (control instanceof HTMLInputElement && control.type === 'checkbox') {
            if (control.checked) next[key] = BOOLEAN_ATTRS.has(key) ? '' : 'true';
            else delete next[key];
            clone.attrs = next;
            return;
          }
          const value = (control as HTMLInputElement | HTMLSelectElement).value;
          if (value.trim() === '' && !urlAttrsOf(clone.tag).has(key)) delete next[key];
          else next[key] = value;
          clone.attrs = next;
        }, true);
      });
    }

    // 节点字段型 trait（`prop: 'field'`）：写节点字段而不是 HTML 属性
    for (const control of this.inspector.querySelectorAll<HTMLElement>('[data-field]')) {
      const field = control.dataset.field!;
      control.addEventListener('change', () => {
        const value =
          control instanceof HTMLInputElement && control.type === 'checkbox'
            ? control.checked
            : (control as HTMLInputElement | HTMLSelectElement).value;
        this.updateNode(
          node.id,
          (clone) => {
            const target = clone as unknown as Record<string, unknown>;
            if (value === '' || value === false) delete target[field];
            else target[field] = value;
          },
          true
        );
      });
    }

    for (const button of this.inspector.querySelectorAll<HTMLElement>('[data-attr-reset]')) {
      button.addEventListener('click', () => {
        const key = button.dataset.attrReset!;
        this.updateNode(node.id, (clone) => {
          const next = { ...clone.attrs };
          delete next[key];
          clone.attrs = next;
        }, true);
      });
    }

    const attrAdd = this.inspector.querySelector<HTMLElement>('#wp-attr-add');
    if (attrAdd) {
      const keyInput = this.inspector.querySelector<HTMLInputElement>('#wp-attr-key')!;
      const valueInput = this.inspector.querySelector<HTMLInputElement>('#wp-attr-value')!;
      attrAdd.addEventListener('click', () => {
        const key = keyInput.value.trim().toLowerCase();
        const value = valueInput.value.trim();
        if (!isValidAttrName(key)) return this.toast('属性名不合法（小写字母开头，不能是事件或 style/class）');
        if (/^(javascript|vbscript):/i.test(value)) return this.toast('该值不允许');
        this.updateNode(node.id, (clone) => {
          clone.attrs = { ...clone.attrs, [key]: value };
        }, true);
        this.renderInspector();
      });
    }

    const textArea = this.inspector.querySelector<HTMLTextAreaElement>('[data-text-node]');
    if (textArea) {
      const textId = textArea.dataset.textNode!;
      const write = (value: string) => {
        const live = this.nodeOf(node.id);
        if (!live || live.kind !== 'element' || !live.children) return;
        const child = live.children.find((item) => item.id === textId);
        if (child && child.kind === 'text') child.text = value;
      };
      textArea.addEventListener('input', () => {
        write(textArea.value);
        this.renderCanvas();
        this.persist();
      });
      textArea.addEventListener('change', () => {
        const value = textArea.value;
        this.updateNode(node.id, (clone) => {
          const child = clone.children?.find((item) => item.id === textId);
          if (child && child.kind === 'text') child.text = value;
        }, true);
      });
    }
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
            const ordered = devices()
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

    for (const btn of this.inspector.querySelectorAll<HTMLElement>('[data-node-action]')) {
      btn.addEventListener('click', () => {
        const action = btn.dataset.nodeAction;
        if (action === 'up') this.nudge(node.id, -1);
        else if (action === 'down') this.nudge(node.id, 1);
        else if (action === 'duplicate') this.duplicateNode(node.id);
        else if (action === 'delete') this.removeNode(node.id);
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

    this.inspector.querySelector('[data-action="up"]')?.addEventListener('click', () => this.nudge(node.id, -1));
    this.inspector.querySelector('[data-action="down"]')?.addEventListener('click', () => this.nudge(node.id, 1));
    this.inspector.querySelector('[data-action="duplicate"]')?.addEventListener('click', () => this.duplicateNode(node.id));
    this.inspector.querySelector('[data-action="delete"]')?.addEventListener('click', () => this.removeNode(node.id));
    this.inspector.querySelector('[data-action="replace-image"]')?.addEventListener('click', () => {
      this.openImageReplaceDialog(node.id);
    });
    this.inspector.querySelector('[data-action="save-fragment"]')?.addEventListener('click', () => {
      this.openSaveFragmentDialog(node.id);
    });

    const altInput = this.inspector.querySelector<HTMLInputElement>('#wp-alt');
    if (node.assetId && altInput) {
      altInput.addEventListener('change', () => {
        const asset = this.project.assets[node.assetId!];
        asset.alt = altInput.value;
        this.persist();
      });
      this.inspector.querySelector('#wp-alt-ok')?.addEventListener('click', () => {
        const asset = this.project.assets[node.assetId!];
        asset.alt = altInput.value;
        asset.altStatus = 'confirmed';
        this.persist();
        this.render();
      });
      this.inspector.querySelector('#wp-alt-deco')?.addEventListener('click', () => {
        const asset = this.project.assets[node.assetId!];
        asset.alt = '';
        asset.altStatus = 'decorative';
        this.persist();
        this.render();
      });
    }
  }

  private duplicateNode(nodeId: string): void {
    const location = this.locationOf(nodeId);
    const source = findNode(this.page().root, nodeId);
    if (!location || !source) return;
    if (!componentTypes.can(source, 'copyable')) {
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
          pageId: page.id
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
        this.project.assets[meta.id] = meta;
        this.assetBytes.set(meta.id, new Uint8Array(await blob.arrayBuffer()));
        for (const target of targets.filter((item) => item.src === src)) {
          const page = this.project.pages.find((item) => item.id === target.pageId);
          const node = page ? findNode(page.root, target.nodeId) : null;
          if (!node || node.kind !== 'element') continue;
          const clone = structuredClone(node);
          // 粘贴元素自带 alt 与新建资产 alt 不一致：资产 alt 是真源，这里只记 W-ALT-CONFLICT
          const inheritedAlt = (node.attrs['alt'] ?? '').trim();
          if (inheritedAlt && meta.alt.trim() && inheritedAlt !== meta.alt.trim()) {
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
      ...entries
        .filter((entry) => entry.status === 'drift')
        .slice(0, 6)
        .map((entry) => ({ title: `${entry.nodeId} @${entry.viewport}`, body: `偏差 ${entry.deltaPx.toFixed(1)}px`, tone: 'error' as const }))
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
    const button = (id: string, html: string) => {
      const el = this.root.querySelector<HTMLElement>(`#${id}`);
      if (el) el.innerHTML = html;
    };
    button('wp-paste', `${ICON.paste} ${escapeHtml(this.t('header.pasteFragment'))}`);
    button('wp-import', `${ICON.upload} ${escapeHtml(this.t('header.importProject'))}`);
    button('wp-save-json', `${ICON.download} ${escapeHtml(this.t('header.exportProject'))}`);
    button('wp-export', `${ICON.package} ${escapeHtml(this.t('header.exportSite'))}`);
    for (const [id, key] of [['wp-undo', 'header.undo'], ['wp-redo', 'header.redo']] as const) {
      const el = this.root.querySelector<HTMLElement>(`#${id}`);
      if (el) {
        el.setAttribute('aria-label', this.t(key));
        el.title = this.t(key);
      }
    }
    this.setStatus(this.t('header.saved'));
    this.render();
  }

  // ---------- 提示 ----------

  private setStatus(text: string, tone?: 'dirty' | 'error'): void {
    this.statusEl.textContent = text;
    if (tone) this.statusEl.dataset.tone = tone;
    else delete this.statusEl.dataset.tone;
  }

  private toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'wp-toast';
    el.textContent = this.t(text);
    document.body.append(el);
    window.setTimeout(() => el.remove(), 2400);
  }

  private drawer(title: string, items: { title: string; body: string; tone?: 'warn' | 'error' }[]): void {
    document.querySelector('.wp-drawer')?.remove();
    const el = document.createElement('section');
    el.className = 'wp-drawer';
    el.innerHTML = `<header><span>${escapeHtml(this.t(title))}</span><button class="wp-icon-btn" type="button" aria-label="${escapeAttr(this.t('关闭'))}">×</button></header>
      <ul>${items
        .map(
          (item) =>
            `<li><code>${escapeHtml(this.t(item.title))}</code><span style="${item.tone === 'error' ? 'color:#b91c1c' : item.tone === 'warn' ? 'color:#92400e' : ''}">${escapeHtml(this.t(item.body))}</span></li>`
        )
        .join('')}</ul>`;
    el.querySelector('button')?.addEventListener('click', () => el.remove());
    document.body.append(el);
  }
}

// ---------- 工具 ----------

const ICON = {
  undo: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/></svg>`,
  redo: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/></svg>`,
  upload: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>`,
  download: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg>`,
  target: `<svg class="wp-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,
  package: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>`,
  paste: `<svg class="wp-icon" viewBox="0 0 24 24"><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M9 4h6v3H9z"/><path d="M10 12h4M10 16h4"/></svg>`
};

function iconOf(group: string): string {
  const paths: Record<string, string> = {
    nav: '<path d="M4 6h16M4 12h10M4 18h7"/>',
    content: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="9" height="6" rx="1.5"/>',
    media: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m7 15 3-3 3 3 2-2 2 2"/>',
    布局: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18M12 12v8"/>',
    文字: '<path d="M4 6h16M9 6v12M15 12h5M15 18h5"/>',
    按钮: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M9 12h6"/>',
    链接: '<path d="M9 15l6-6"/><path d="M8 12 6 14a3 3 0 0 0 4 4l2-2"/><path d="M16 12l2-2a3 3 0 0 0-4-4l-2 2"/>',
    图片: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 4-4 3 3 2-2 4 4"/>',
    视频: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    表单: '<rect x="3" y="6" width="18" height="5" rx="1.5"/><rect x="3" y="14" width="18" height="5" rx="1.5"/>'
  };
  return `<svg class="wp-icon" viewBox="0 0 24 24">${paths[group] ?? paths.content}</svg>`;
}

/* ------------------------------------------------------------ 站点主题面板 */

const HEADING_LABELS: Array<[string, string]> = [
  ['h1', 'H1'],
  ['h2', 'H2'],
  ['h3', 'H3'],
  ['h4', 'H4'],
  ['h5', 'H5'],
  ['h6', 'H6']
];

const WEIGHT_OPTIONS: Array<[string, string]> = [
  ['400', '400 常规'],
  ['500', '500 中等'],
  ['600', '600 半粗'],
  ['700', '700 加粗'],
  ['800', '800 特粗']
];

const SCHEME_OPTIONS: Array<[string, string, string]> = [
  ['light', '浅色', '站点固定浅色'],
  ['dark', '深色', '站点固定深色'],
  ['auto', '跟随系统', '按浏览器 prefers-color-scheme 切换'],
  ['switch', '页内切换', '页面上放按钮，访问者自己点']
];

const SCHEME_LABEL: Record<string, string> = { light: '浅色', dark: '深色', auto: '跟随系统', switch: '页内切换' };

/** 变量 → 主题里的实际色值：取色器只认 #rrggbb，遇到 `var(--wp-…)` 要先解开 */
const THEME_COLOR_VARS: Record<string, (theme: SiteTheme) => string> = {
  '--wp-color-primary': (theme) => theme.colors.primary,
  '--wp-color-secondary': (theme) => theme.colors.secondary,
  '--wp-color-accent': (theme) => theme.colors.accent,
  '--wp-color-success': (theme) => theme.colors.success,
  '--wp-color-warning': (theme) => theme.colors.warning,
  '--wp-color-error': (theme) => theme.colors.error,
  '--wp-color-bg': (theme) => theme.body.background,
  '--wp-color-text': (theme) => theme.body.color,
  '--wp-btn-bg': (theme) => theme.button.background,
  '--wp-btn-color': (theme) => theme.button.color,
  '--wp-link-color': (theme) => theme.link.color
};

function resolveColorPreview(theme: SiteTheme, value: string, depth = 0): string {
  const text = value.trim();
  const match = /^var\((--[\w-]+)\)$/.exec(text);
  if (!match || depth > 2) return text;
  const lookup = THEME_COLOR_VARS[match[1]];
  if (!lookup) return text;
  return resolveColorPreview(theme, lookup(theme), depth + 1);
}

function injectBaseCss(doc: Document, css: string = baseCss): HTMLStyleElement {
  let style = doc.head.querySelector<HTMLStyleElement>('style[data-wp-base]');
  if (!style) {
    style = doc.createElement('style');
    style.setAttribute('data-wp-base', '');
    // 必须在所有编辑器样式之前：preflight + 主题是基线，editor.css 负责把编辑器自身的外观接过去
    doc.head.prepend(style);
  }
  if (style.textContent !== css) style.textContent = css;
  return style;
}

function countNodes(node: Node): number {
  if (node.kind === 'text') return 1;
  let total = 1;
  for (const child of node.children ?? []) total += countNodes(child);
  for (const list of Object.values(node.slots ?? {})) for (const child of list) total += countNodes(child);
  return total;
}

function countNav(items: NavItem[]): number {
  return items.reduce((sum, item) => sum + 1 + countNav(item.children), 0);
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
