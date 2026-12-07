/**
 * 存档编排（核心层）：防抖、状态、钩子、后端切换。
 *
 * 与 GrapesJS `StorageManager` 对齐的点：
 * - `onStore` / `onLoad` 两个置换形钩子，宿主与插件可在存取两侧加壳（盖章、裁剪、压缩、迁移）；
 * - 防抖写入，多次编辑只落一次盘；
 * - 失败不抛给调用方，只把 `state` 标成 `error` / 降级，UI 自己决定怎么提示。
 */
import type { StorageAdapter } from './adapters';
import { localAdapter, memoryAdapter, remoteAdapter, withFallback, type RemoteAdapterOptions } from './adapters';
import { idbAdapter } from './projectStorage';

export type ProjectStoreMode = 'idb' | 'local' | 'remote' | 'memory' | string;

export interface ProjectStoreState {
  /** 当前后端 id（可能带兜底，如 `idb+local`） */
  mode: ProjectStoreMode;
  lastSavedAt: string | null;
  /** 最近一次失败原因；成功后清空 */
  error: string | null;
  /** 数据只落在备用后端（远端挂了 / 配额满），下次启动应提示恢复 */
  degraded: boolean;
}

export interface ProjectStoreOptions<T> {
  /** 自定义后端；缺省 IndexedDB + localStorage 兜底 */
  adapter?: StorageAdapter<T>;
  /** 远端配置，与 `adapter` 二选一；给了就自动挂本地兜底 */
  remote?: RemoteAdapterOptions<T>;
  /** 备用后端；失败时落这里。传 `false` 关闭兜底 */
  fallback?: StorageAdapter<T> | false;
  /** 写入防抖（ms），默认 600 */
  debounceMs?: number;
  /** 保存前的置换形 */
  onStore?: (data: T) => T | Promise<T>;
  /** 读取后的置换形（迁移旧结构的最佳位置） */
  onLoad?: (data: T) => T | Promise<T>;
}

const LOCAL_KEY = 'webpager.project.backup';

/** 读取当前后端是否处于"只落了备用后端"的状态 */
function degradedOf(adapter: StorageAdapter<unknown>): boolean {
  return 'degraded' in adapter ? Boolean((adapter as { degraded?: boolean }).degraded) : false;
}

export class ProjectStore<T> {
  state: ProjectStoreState;
  private readonly adapter: StorageAdapter<T>;
  private readonly onStore?: (data: T) => T | Promise<T>;
  private readonly onLoad?: (data: T) => T | Promise<T>;
  private readonly debounceMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: T | null = null;

  constructor(options: ProjectStoreOptions<T> = {}) {
    const fallback =
      options.fallback === false
        ? null
        : options.fallback ?? (typeof window === 'undefined' ? memoryAdapter<T>() : localAdapter<T>(LOCAL_KEY));

    let primary: StorageAdapter<T>;
    if (options.adapter) primary = options.adapter;
    else if (options.remote) primary = remoteAdapter<T>(options.remote);
    else primary = typeof window === 'undefined' ? memoryAdapter<T>() : idbAdapter<T>();

    this.adapter = fallback ? withFallback(primary, fallback) : primary;
    this.onStore = options.onStore;
    this.onLoad = options.onLoad;
    this.debounceMs = options.debounceMs ?? 600;
    this.state = { mode: this.adapter.id, lastSavedAt: null, error: null, degraded: false };
  }

  /** 防抖写入；`flush()` 可立即落盘（导出、卸载前调） */
  schedule(data: T): void {
    this.pending = data;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const data = this.pending;
    if (!data) return;
    this.pending = null;
    await this.write(data);
  }

  async write(data: T): Promise<void> {
    try {
      const shaped = this.onStore ? await this.onStore(data) : data;
      await this.adapter.store(shaped);
      this.state = {
        mode: this.adapter.id,
        lastSavedAt: new Date().toISOString(),
        error: null,
        degraded: degradedOf(this.adapter)
      };
    } catch (error) {
      this.state = {
        mode: this.adapter.id,
        lastSavedAt: this.state.lastSavedAt,
        error: error instanceof Error ? error.message : String(error),
        degraded: true
      };
    }
  }

  async load(): Promise<T | null> {
    try {
      const raw = await this.adapter.load();
      if (!raw) return null;
      this.state = { ...this.state, mode: this.adapter.id, degraded: degradedOf(this.adapter) };
      return this.onLoad ? await this.onLoad(raw) : raw;
    } catch (error) {
      this.state = { ...this.state, error: error instanceof Error ? error.message : String(error) };
      return null;
    }
  }

  async clear(): Promise<void> {
    this.pending = null;
    await this.adapter.clear?.();
  }
}
