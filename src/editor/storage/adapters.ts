/**
 * 存储后端适配器（核心层，无 DOM 依赖 —— 只碰最标准的 Web API）。
 *
 * 参照 GrapesJS 的 `IStorage { load, store }`：编辑器不关心"存到哪"，只关心能不能存取。
 * 由此可以随意换成 IndexedDB / localStorage / 远端接口 / 宿主自己的实现，
 * 远端失败时用 `withFallback` 落到本地并标记降级，下次启动提示恢复。
 */

export interface StorageAdapter<T> {
  /** 用于状态栏展示：`idb` / `local` / `remote` / `memory` */
  readonly id: string;
  load(): Promise<T | null>;
  store(data: T): Promise<void>;
  clear?(): Promise<void>;
}

/** 内存后端：测试、隐私模式兜底，或宿主自己接管持久化时用 */
export function memoryAdapter<T>(initial: T | null = null): StorageAdapter<T> {
  let value = initial;
  return {
    id: 'memory',
    async load() {
      return value;
    },
    async store(data: T) {
      value = data;
    },
    async clear() {
      value = null;
    },
    /** 仅供测试/调试读取 */
    peek() {
      return value;
    }
  } as StorageAdapter<T> & { peek(): T | null };
}

/** localStorage 后端：同步小数据，适合当远端失败时的本地兜底 */
export function localAdapter<T>(key: string): StorageAdapter<T> {
  return {
    id: 'local',
    async load() {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch {
        return null;
      }
    },
    async store(data: T) {
      window.localStorage.setItem(key, JSON.stringify(data));
    },
    async clear() {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // 隐私模式：清不掉也不影响
      }
    }
  };
}

export interface RemoteAdapterOptions<T> {
  /** 保存地址 */
  urlStore: string;
  /** 读取地址；缺省与 `urlStore` 相同 */
  urlLoad?: string;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  /** 是否以 JSON 发送（默认 true） */
  contentTypeJson?: boolean;
  /** 超时（ms），默认 8000 */
  timeoutMs?: number;
  /** 返回给后端的自定义请求参数（如 csrf） */
  fetchOptions?: (init: RequestInit) => RequestInit;
  /** 请求前置换形（加壳、盖章） */
  onStore?: (data: T) => unknown;
  /** 响应后置换形（拆壳） */
  onLoad?: (raw: unknown) => T | null;
}

/** 远端后端：任何"能收发 JSON"的服务都能接 */
export function remoteAdapter<T>(options: RemoteAdapterOptions<T>): StorageAdapter<T> {
  const fetchWithTimeout = async (url: string, init: RequestInit): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
    try {
      return await fetch(url, { ...(options.fetchOptions?.(init) ?? init), signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    id: 'remote',
    async load() {
      const url = options.urlLoad ?? options.urlStore;
      const response = await fetchWithTimeout(url, {
        method: 'GET',
        headers: { ...(options.headers ?? {}) },
        credentials: options.credentials ?? 'include'
      });
      if (!response.ok) throw new Error(`远端读取失败：HTTP ${response.status}`);
      const raw = await response.json();
      if (options.onLoad) return options.onLoad(raw);
      return (raw as { project?: T })?.project ?? (raw as T);
    },
    async store(data: T) {
      const body = options.onStore ? options.onStore(data) : data;
      const response = await fetchWithTimeout(options.urlStore, {
        method: 'POST',
        headers: {
          ...(options.contentTypeJson === false ? {} : { 'content-type': 'application/json' }),
          ...(options.headers ?? {})
        },
        credentials: options.credentials ?? 'include',
        body: options.contentTypeJson === false ? String(body) : JSON.stringify(body)
      });
      if (!response.ok) throw new Error(`远端保存失败：HTTP ${response.status}`);
    }
  };
}

export interface FallbackAdapter<T> extends StorageAdapter<T> {
  /** 主后端最近一次失败原因（成功后清空） */
  lastPrimaryError: Error | null
  /** 本轮是否启用了兜底（说明有数据只落在备用后端） */
  degraded: boolean;
}

/**
 * 主后端失败时自动落备用后端（对应 GrapesJS storage 的 `recovery`）。
 * 读取顺序相反：先读主，主读不到/报错才读备用，并用 `degraded` 提示"这份可能是旧的"。
 */
export function withFallback<T>(primary: StorageAdapter<T>, backup: StorageAdapter<T>): FallbackAdapter<T> {
  const adapter: FallbackAdapter<T> = {
    id: `${primary.id}+${backup.id}`,
    lastPrimaryError: null,
    degraded: false,
    async load() {
      try {
        const data = await primary.load();
        adapter.lastPrimaryError = null;
        return data;
      } catch (error) {
        adapter.lastPrimaryError = error instanceof Error ? error : new Error(String(error));
        adapter.degraded = true;
        return backup.load();
      }
    },
    async store(data: T) {
      try {
        await primary.store(data);
        adapter.lastPrimaryError = null;
        adapter.degraded = false;
        if (backup.clear) await backup.clear();
      } catch (error) {
        adapter.lastPrimaryError = error instanceof Error ? error : new Error(String(error));
        adapter.degraded = true;
        await backup.store(data);
      }
    },
    async clear() {
      await primary.clear?.();
      await backup.clear?.();
    }
  };
  return adapter;
}
