/**
 * 图标缓存的持久化适配（只写业务语义，不碰 IndexedDB 事务）。
 *
 * 三块互不相干的数据各一个 store：
 * - `collections`：`prefix → { names, total, ts }`，浏览模式的名字表；
 * - `icons`：`id → { body, width, height, ts }`，**存原始 body（`currentColor` 未替换）**，
 *   颜色在读取时替换——换色不需要再请求，也不会为每个颜色存一份；
 * - `search`：`query+prefix+limit → { ids, total, ts }`，只在「全部集合」模式下用。
 *
 * 连接复用、事务收尾、坏库降级都在框架层的 `storage/idb.ts`：这里只声明「一个库、三个 store」
 * 和键值形状，插件不再自己写 `indexedDB.open`。
 */
import {
  idbKeyValueStore,
  memoryKeyValueStore,
  openIdbDatabase,
  type KeyValueStore
} from '../../storage/idb';

export type IconCacheArea = 'collections' | 'icons' | 'search';

const AREAS: IconCacheArea[] = ['collections', 'icons', 'search'];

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
  return fromStores('memory', buildStores(() => memoryKeyValueStore()));
}

export interface IdbIconCacheOptions {
  /** 库名是**缓存契约**：改名等于让老缓存失效一次（不影响工程，但会多一轮请求） */
  dbName?: string;
}

/**
 * IndexedDB 后端：刷新、关标签再打开都不用重拉。
 * `indexedDB` 不可用（隐私模式 / SSR）时自动退回内存后端，宿主无需分支。
 */
export function idbIconCache(options: IdbIconCacheOptions = {}): IconCacheStore {
  // 一个库、三个 store：schema 只在这里声明一次（同一页面里其他模块复用同一连接）
  const connection = openIdbDatabase({
    name: options.dbName ?? 'webpager-icons',
    upgrade: (db) => {
      for (const area of AREAS) {
        if (!db.objectStoreNames.contains(area)) db.createObjectStore(area);
      }
    }
  });
  return fromStores('idb', buildStores((area) => idbKeyValueStore(connection, area)));
}

function buildStores(make: (area: IconCacheArea) => KeyValueStore): Record<IconCacheArea, KeyValueStore> {
  const stores = {} as Record<IconCacheArea, KeyValueStore>;
  for (const area of AREAS) stores[area] = make(area);
  return stores;
}

/** 收成带区域参数的一层：调用方（`IconifyClient`）不关心 store 名 */
function fromStores(kind: string, stores: Record<IconCacheArea, KeyValueStore>): IconCacheStore {
  return {
    kind,
    get: (area, key) => stores[area].get(key),
    getMany: (area, keys) => stores[area].getMany(keys),
    put: (area, key, value) => stores[area].put(key, value),
    putMany: (area, entries) => stores[area].putMany(entries)
  };
}