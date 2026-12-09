/**
 * 编辑器配置（核心层，无 DOM 依赖）。
 *
 * 目标是「后期可灵活配置、动态扩展」：功能开关、插件清单、插件选项、错误出口都在这里声明，
 * 宿主只需传一份普通对象，不需要改编辑器源码。
 */
import type { Project } from '../model/types';
import type { RemoteAssetStorage } from '../assets/remoteStorage';
import type { RemoteAdapterOptions, StorageAdapter } from '../storage/adapters';
import type { Messages } from './i18n';
import type { PluginEntry, PluginPersistenceOptions } from './plugins';

export interface EditorFeatures {
  /** 粘贴 HTML 建片段（顶栏按钮 + 片段库入口） */
  pasteFragment?: boolean;
  /** 选中节点“另存为片段” */
  saveFragment?: boolean;
  /** 导入 / 导出 `.wp.json` */
  importProject?: boolean;
  exportProject?: boolean;
  /** 几何指纹 */
  fingerprint?: boolean;
  /** 导出站点 zip */
  exportSite?: boolean;
}

export interface EditorStorageOptions {
  /** 启动时读存档（关掉即每次从空工程开始，适合嵌入演示） */
  autoRestore?: boolean;
  /** 自定义后端（宿主自己的实现）；缺省 IndexedDB + localStorage 兜底 */
  adapter?: StorageAdapter<Project>;
  /** 远端存取地址；给了就自动挂本地兜底，失败时降级并提示恢复 */
  remote?: RemoteAdapterOptions<Project>;
  /** 写入防抖（ms），默认 600 */
  debounceMs?: number;
  /** 保存前加壳 / 读取后拆壳（迁移旧结构也放这里） */
  onStore?: (data: Project) => Project | Promise<Project>;
  onLoad?: (data: Project) => Project | Promise<Project>;
}

export interface EditorAssetOptions {
  /**
   * 素材字节是否落 IndexedDB（默认 `true`）。
   * `false` = 退回内存，刷新即丢，只适合一次性演示或测试。
   */
  persist?: boolean;
  /** IndexedDB 库名；改动等于丢掉已有用户的素材，默认 `webpager-assets` */
  dbName?: string;
  /** 远端素材存储（OSS / S3 / 自家上传接口）：给了就上传换 URL，不再本地存字节 */
  remote?: RemoteAssetStorage | null;
}

export interface EditorChangeOptions {
  /** 改动事件合并窗口（ms）；`0` = 每次改动立即广播（与合并前行为一致） */
  coalesceMs?: number;
  /** 最长等待（ms）：连续改动一直不断时，到点先广播一次 */
  maxWaitMs?: number;
}

/** 左右侧栏宽度 / 拖动范围；`width` 缺省时沿用样式表（左 264px、右 320px） */
export interface EditorLayoutSideOptions {
  width?: number;
  min?: number;
  max?: number;
}

export interface EditorLayoutOptions {
  /** 左右栏与画布之间的分隔条是否可拖动；默认 `true` */
  resizable?: boolean;
  rail?: EditorLayoutSideOptions;
  inspector?: EditorLayoutSideOptions;
}

export interface ResolvedEditorLayout {
  resizable: boolean;
  rail: { width?: number; min: number; max: number };
  inspector: { width?: number; min: number; max: number };
}

export interface EditorConfig<E = unknown> {
  /**
   * 初始运行模式：`edit` / `readonly` / `preview`。
   * 只读模式下所有写入口（commit / undo / redo）直接返回，画布只能看不能改；
   * 运行期用 `editor.mode.set(...)` 切换。
   */
  mode?: 'edit' | 'readonly' | 'preview';
  /** 启动时注册的自定义设备（宽 / 高 / 图标 / 标签 / 媒体条件），与运行时 `editor.registerDevice` 等价 */
  devices?: import('../model/devices').DeviceBreakpoint[];
  /** 界面语言（`zh-CN` / `en-US` …）；缺省 `zh-CN`，缺失的键自动回退 */
  locale?: string;
  /** 追加 / 覆盖文案包：`{ 'en-US': { header: { undo: 'Undo' } } }` */
  messages?: Record<string, Messages>;
  /** 插件清单：插件对象、已注册 id、或 `() => import(...)` 懒加载函数 */
  plugins?: PluginEntry<E>[];
  /** 按插件 id 传选项，与插件 `defaults` 深合并 */
  pluginsOpts?: Record<string, Record<string, unknown>>;
  /** 插件激活结果的持久化；`false` 关闭 */
  pluginPersistence?: PluginPersistenceOptions | false;
  features?: EditorFeatures;
  /** 左栏 / 画布 / 右栏的拖动联动与初始宽度 */
  layout?: EditorLayoutOptions;
  storage?: EditorStorageOptions;
  /** 素材字节的持久化与远端存储；缺省 IndexedDB 本地存、按 SHA-256 去重 */
  assets?: EditorAssetOptions;
  change?: EditorChangeOptions;
  /**
   * Tailwind 运行时探针（§6.3）：`off` 恒为 normal（测试 / 已知环境正常时用），
   * `auto` 启动后实测 `p-4` 是否生效，失败即进受限模式。默认 `off`，宿主显式开。
   */
  runtimeProbe?: 'auto' | 'off';
  /** 全局错误出口：插件、命令、生命周期钩子的异常都汇到这里 */
  onError?: (error: Error, context: string) => void;
}

export interface ResolvedEditorConfig<E = unknown> {
  mode: 'edit' | 'readonly' | 'preview';
  devices: import('../model/devices').DeviceBreakpoint[];
  locale: string;
  messages: Record<string, Messages>;
  plugins: PluginEntry<E>[];
  pluginsOpts: Record<string, Record<string, unknown>>;
  pluginPersistence: PluginPersistenceOptions | false;
  features: Required<EditorFeatures>;
  layout: ResolvedEditorLayout;
  storage: EditorStorageOptions & { autoRestore: boolean };
  assets: EditorAssetOptions & { persist: boolean };
  change: Required<EditorChangeOptions>;
  runtimeProbe: 'auto' | 'off';
  onError: (error: Error, context: string) => void;
}

export const DEFAULT_FEATURES: Required<EditorFeatures> = {
  pasteFragment: true,
  saveFragment: true,
  importProject: true,
  exportProject: true,
  fingerprint: true,
  exportSite: true
};

export const DEFAULT_STORAGE: EditorStorageOptions & { autoRestore: boolean } = {
  autoRestore: true
};

export const DEFAULT_ASSETS: EditorAssetOptions & { persist: boolean } = {
  persist: true
};

export const DEFAULT_CHANGE: Required<EditorChangeOptions> = {
  coalesceMs: 60,
  maxWaitMs: 400
};

export const DEFAULT_LAYOUT: ResolvedEditorLayout = {
  resizable: true,
  // `width` 才是打开时的初始宽度；`min / max` 只限制拖动范围，不会把面板撑到 min
  rail: { width: 380, min: 260, max: 480 },
  inspector: { min: 240, max: 560 }
};

export function resolveEditorConfig<E = unknown>(config: EditorConfig<E> = {}): ResolvedEditorConfig<E> {
  return {
    mode: config.mode ?? 'edit',
    devices: config.devices ?? [],
    locale: config.locale ?? 'zh-CN',
    messages: config.messages ?? {},
    plugins: config.plugins ?? [],
    pluginsOpts: config.pluginsOpts ?? {},
    pluginPersistence: config.pluginPersistence ?? {},
    features: { ...DEFAULT_FEATURES, ...(config.features ?? {}) },
    layout: {
      resizable: config.layout?.resizable ?? DEFAULT_LAYOUT.resizable,
      rail: { ...DEFAULT_LAYOUT.rail, ...(config.layout?.rail ?? {}) },
      inspector: { ...DEFAULT_LAYOUT.inspector, ...(config.layout?.inspector ?? {}) }
    },
    storage: { ...DEFAULT_STORAGE, ...(config.storage ?? {}) },
    assets: { ...DEFAULT_ASSETS, ...(config.assets ?? {}) },
    change: { ...DEFAULT_CHANGE, ...(config.change ?? {}) },
    runtimeProbe: config.runtimeProbe ?? 'off',
    onError:
      config.onError ??
      ((error, context) => {
        console.error(`[webpager] ${context}`, error);
      })
  };
}
