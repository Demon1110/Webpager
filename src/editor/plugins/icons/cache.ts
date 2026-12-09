/**
 * 图标插件的持久缓存（策略模式：内存 / IndexedDB）。
 *
 * 为什么要单独一层：图标的名字表（mdi 一万多条）和图形主体**几乎不变**，但都不属于工程数据，
 * 不该写进 `project.assets` 或工程 JSON。放 IndexedDB 的好处是刷新、关标签再打开都不用重新拉，
 * 一个设计师一天里反复开面板只有第一次联网。
 *
 * 三块互不相干的数据：
 * - `collections`：`prefix → { names, total }`，浏览模式的名字表；
 * - `icons`：`id → { body, width, height }`，**存原始 body（`currentColor` 未替换）**，
 *   颜色在读取时替换——这样换颜色不需要再请求，也不会为每个颜色存一份；
 * - `search`：`query+prefix+limit → { ids, total }`，只在「全部集合」模式下用。
 *
 * 键值对都是 out-of-line key：三个 store 的 value 形状不同，但读取方（`IconifyClient`）自己知道
 * 该期待什么，所以这里不做泛型映射，只按区域批量读写。
 */
export type IconCacheArea = 'collections' | 'icons' | 'search';

export interface IconCacheStore {
  /** 后端标识（`idb` / `memory` / 宿主自定义），状态与调试用 */
  readonly kind: string;
  get<T>(area: IconCacheArea, key: string): Promise<T | null>;
  getMany<T>(area: IconCacheArea, keys: string[]): Promise<Map<string, T>>;
  put<T>(area: IconCacheArea, key: string, value: T): Promise<void>;
  putMany<T>(area: IconCacheArea, entries: Array<[string, T]>): Promise<void>;
}

/** 内存后端：隐私模式 / SSR / 测试的兜底，接口与 IndexedDB 完全一致 */
export function memoryIconCache(): IconCacheStore {
  const areas: Record<IconCacheArea, Map<string, unknown>> = {
    collections: new Map(),
    icons: new Map(),
    search: new Map()
  };
  return {
    kind: 'memory',
    async get<T>(area: IconCacheArea, key: string): Promise<T | null> {
      return (areas[area].get(key) as T | undefined) ?? null;
    },
    async getMany<T>(area: IconCacheArea, keys: string[]): Promise<Map<string, T>> {
      const out = new Map<string, T>();
      for (const key of keys) {
        const value = areas[area].get(key);
        if (value !== undefined) out.set(key, value as T);
      }
      return out;
    },
    async put<T>(area: IconCacheArea, key: string, value: T): Promise<void> {
      areas[area].set(key, value);
    },
    async putMany<T>(area: IconCacheArea, entries: Array<[string, T]>): Promise<void> {
      for (const [key, value] of entries) areas[area].set(key, value);
    }
  };
}

export interface IdbIconCacheOptions {
  /** 库名是**缓存契约**：改名等于让老缓存失效一次（不影响工程，但会多一轮请求） */
  dbName?: string;
}

/**
 * IndexedDB 后端：刷新不重拉。
 * `indexedDB` 不可用（隐私模式 / SSR）时静默退回内存后端，宿主无需分支。
 * 所有失败都吞掉——缓存坏了只是多一次网络请求，不该让面板报错。
 */
export function idbIconCache(options: IdbIconCacheOptions = {}): IconCacheStore {
  if (typeof indexedDB === 'undefined') return memoryIconCache();

  const dbName = options.dbName ?? 'webpager-icons';
  const areas: IconCacheArea[] = ['collections', 'icons', 'search'];
  const fallback = memoryIconCache();
  /** 读写失败过的区域：后续直接走内存，避免每个图标都撞一次坏库 */
  const broken = new Set<IconCacheArea>();
  let db: IDBDatabase | null = null;

  const open = (): Promise<IDBDatabase | null> => {
    if (db) return Promise.resolve(db);
    return new Promise((resolve) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(dbName, 1);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const conn = request.result;
        for (const area of areas) {
          if (!conn.objectStoreNames.contains(area)) conn.createObjectStore(area);
        }
      };
      request.onsuccess = () => {
        db = request.result;
        // 别的标签页升级库时先让路，否则它会被 block
        db.onversionchange = () => {
          db?.close();
          db = null;
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  };

  const run = async <T>(
    area: IconCacheArea,
    mode: IDBTransactionMode,
    job: (store: IDBObjectStore, setResult: (value: T) => void) => void
  ): Promise<T | null> => {
    if (broken.has(area)) return null;
    const conn = await open();
    if (!conn || !conn.objectStoreNames.contains(area)) {
      broken.add(area);
      return null;
    }
    return new Promise<T | null>((resolve) => {
      let result: T | null = null;
      try {
        const transaction = conn.transaction(area, mode);
        // 结果由 job 在各自的 onsuccess 里回填，事务提交后再交出去（写操作也等落盘）
        job(transaction.objectStore(area), (value) => {
          result = value;
        });
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => {
          broken.add(area);
          resolve(null);
        };
        transaction.onabort = () => resolve(null);
      } catch {
        broken.add(area);
        resolve(null);
      }
    });
  };

  return {
    kind: 'idb',
    async get<T>(area: IconCacheArea, key: string): Promise<T | null> {
      const value = await run<T>(area, 'readonly', (store, setResult) => {
        const request = store.get(key);
        request.onsuccess = () => {
          if (request.result !== undefined) setResult(request.result as T);
        };
      });
      return value ?? (await fallback.get<T>(area, key));
    },
    async getMany<T>(area: IconCacheArea, keys: string[]): Promise<Map<string, T>> {
      if (!keys.length) return new Map<string, T>();
      const found = await run<Map<string, T>>(area, 'readonly', (store, setResult) => {
        const collected = new Map<string, T>();
        keys.forEach((key, index) => {
          const request = store.get(key);
          // 同一事务里的请求按创建顺序触发 success，所以最后一个回填时 collected 已经全了
          request.onsuccess = () => {
            if (request.result !== undefined) collected.set(key, request.result as T);
            if (index === keys.length - 1) setResult(collected);
          };
        });
      });
      const out = new Map<string, T>(found ?? []);
      const miss = keys.filter((key) => !out.has(key));
      if (miss.length) {
        const rest = await fallback.getMany<T>(area, miss);
        for (const [key, value] of rest) out.set(key, value);
      }
      return out;
    },
    async put<T>(area: IconCacheArea, key: string, value: T): Promise<void> {
      const ok = await run<boolean>(area, 'readwrite', (store, setResult) => {
        const request = store.put(value, key);
        request.onsuccess = () => setResult(true);
      });
      if (ok === null) await fallback.put<T>(area, key, value);
    },
    async putMany<T>(area: IconCacheArea, entries: Array<[string, T]>): Promise<void> {
      if (!entries.length) return;
      const ok = await run<boolean>(area, 'readwrite', (store, setResult) => {
        let last: IDBRequest | null = null;
        for (const [key, value] of entries) last = store.put(value, key);
        last!.onsuccess = () => setResult(true);
      });
      if (ok === null) await fallback.putMany<T>(area, entries);
    }
  };
}