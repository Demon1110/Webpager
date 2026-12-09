/**
 * IndexedDB 基础设施（框架存储层，`storage/` 与 `adapters.ts` / `projectStorage.ts` 同级）。
 *
 * 这不是给某个插件加的壳：素材字节、工程快照、图标缓存原本各写一套 `indexedDB.open` +
 * 事务收尾 + 降级，三份代码里「onblocked 怎么办」「versionchange 怎么让路」「事务什么时候算落盘」
 * 各答各的。这里只保留一处实现，上层描述**要哪个库、哪些 store、这个事务里干什么**。
 *
 * 三条约定（插件/宿主都按这个用）：
 * - **连接按库名复用**：同一页面多个模块开同一个库拿到同一个连接，不会互相 block；
 * - **一个库的 schema 只声明一次**（同进程内以第一次 `openIdbDatabase` 的 `upgrade` 为准），
 *   因为 IndexedDB 的 `version=1` 只在首次建库时触发 `upgradeneeded`；
 * - **失败不抛**：返回 `{ ok: false, reason }`，由上层决定退回内存还是报给用户。
 *   缓存坏了只是多一次网络，不该让编辑器崩掉。
 */

/** 事务结果：`value` 由 job 自己回填，事务 `complete` 之后才交出（写操作也等落盘） */
export type IdbResult<T> = { ok: true; value: T | null } | { ok: false; reason: 'unavailable' | 'failed' };

/** `indexedDB` 存在且能打开（隐私模式、老浏览器、非浏览器环境下为 false） */
export function isIdbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

export interface IdbDatabaseOptions {
  /** 库名是**存档契约**：改名等于丢掉用户已有数据 */
  name: string;
  /** 只在需要改结构时加，普通业务不要动 */
  version?: number;
  /** 建库 / 升级时调用；一个库只声明一次 schema */
  upgrade?: (db: IDBDatabase) => void;
}

/** 进程内连接表：库名@版本号 → 打开中的连接 */
const connections = new Map<string, Promise<IDBDatabase | null>>();

/**
 * 打开（或复用）一个库。`indexedDB` 不可用时 resolve `null`，调用方自己走降级。
 * 拿到的连接在别的标签页升级库时会主动关闭并让出，之后再次调用会重新打开。
 */
export function openIdbDatabase(options: IdbDatabaseOptions): Promise<IDBDatabase | null> {
  if (!isIdbAvailable()) return Promise.resolve(null);
  const version = options.version ?? 1;
  const key = `${options.name}@${version}`;
  const existing = connections.get(key);
  if (existing) return existing;

  const opening = new Promise<IDBDatabase | null>((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(options.name, version);
    } catch {
      connections.delete(key);
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      try {
        options.upgrade?.(request.result);
      } catch (error) {
        // schema 出错不该让整个库打不开：已有 store 照常用，缺的由调用方按 failed 降级
        console.warn('[webpager] IndexedDB 升级回调抛错，已忽略', error);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // 别的标签页要升级时先让路，否则它会被永久 block
      db.onversionchange = () => {
        db.close();
        connections.delete(key);
      };
      resolve(db);
    };
    request.onerror = () => {
      connections.delete(key);
      resolve(null);
    };
    // 被别的连接挡住：先当不可用，不排队等（缓存/字节都有内存兜底）
    request.onblocked = () => resolve(null);
  });

  connections.set(key, opening);
  return opening;
}

/** 忘了它（测试清理 / 宿主想彻底重置某个库的连接） */
export function closeIdbDatabase(name: string, version = 1): void {
  const key = `${name}@${version}`;
  void connections.get(key)?.then((db) => db?.close());
  connections.delete(key);
}

/**
 * 在**一个事务**里跑一段逻辑（多 store 也行），事务提交后交回 `job` 回填的值。
 *
 * ```ts
 * const result = await runIdbTransaction(db, ['blobs', 'hashes'], 'readwrite', (tx, set) => {
 *   tx.objectStore('blobs').put(record);
 *   tx.objectStore('hashes').put(id, hash);
 *   set(id);            // 可选：回填结果
 * });
 * ```
 *
 * 返回 `{ ok: false }` 的两种情况：拿不到连接（`unavailable`）、事务失败 / 中止 / store 不存在（`failed`）。
 */
export function runIdbTransaction<T>(
  db: IDBDatabase | null | Promise<IDBDatabase | null>,
  storeNames: string | string[],
  mode: IDBTransactionMode,
  job: (tx: IDBTransaction, setValue: (value: T) => void) => void
): Promise<IdbResult<T>> {
  return Promise.resolve(db).then((conn) => {
    if (!conn) return { ok: false, reason: 'unavailable' } as IdbResult<T>;
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    if (names.some((name) => !conn.objectStoreNames.contains(name))) {
      return { ok: false, reason: 'failed' } as IdbResult<T>;
    }
    return new Promise<IdbResult<T>>((resolve) => {
      let value: T | null = null;
      try {
        const tx = conn.transaction(names, mode);
        tx.oncomplete = () => resolve({ ok: true, value });
        tx.onerror = () => resolve({ ok: false, reason: 'failed' });
        tx.onabort = () => resolve({ ok: false, reason: 'failed' });
        job(tx, (next) => {
          value = next;
        });
      } catch {
        resolve({ ok: false, reason: 'failed' });
      }
    });
  });
}

/**
 * 单 store 的键值存储（out-of-line key）：插件与宿主都能直接用的持久化能力，
 * 不必再自己关心 IndexedDB 的事务收尾。
 */
export interface KeyValueStore {
  /** 后端标识（`idb` / `memory`），状态行与调试用 */
  readonly kind: string;
  get<T>(key: string): Promise<T | null>;
  getMany<T>(keys: string[]): Promise<Map<string, T>>;
  put<T>(key: string, value: T): Promise<void>;
  putMany<T>(entries: Array<[string, T]>): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

/** 内存后端：隐私模式 / SSR / 测试兜底，接口与 IndexedDB 完全一致 */
export function memoryKeyValueStore(): KeyValueStore {
  const map = new Map<string, unknown>();
  return {
    kind: 'memory',
    async get<T>(key: string) {
      return (map.get(key) as T | undefined) ?? null;
    },
    async getMany<T>(keys: string[]) {
      const out = new Map<string, T>();
      for (const key of keys) {
        const value = map.get(key);
        if (value !== undefined) out.set(key, value as T);
      }
      return out;
    },
    async put<T>(key: string, value: T) {
      map.set(key, value);
    },
    async putMany<T>(entries: Array<[string, T]>) {
      for (const [key, value] of entries) map.set(key, value);
    },
    async delete(key: string) {
      map.delete(key);
    },
    async clear() {
      map.clear();
    }
  };
}

/**
 * 建一个落 IndexedDB 的键值存储。
 *
 * - `connection` 传 `openIdbDatabase(...)` 的返回值（Promise 也行），同一库的多个 store 共用一个连接；
 * - store 必须已在 `upgrade` 里建好，否则第一次读写就会 `failed` 并永久降级到内存；
 * - 读失败会退回**本实例的内存副本**，写失败也只写内存——缓存语义下这是对的。
 */
export function idbKeyValueStore(
  connection: IDBDatabase | Promise<IDBDatabase | null> | null,
  storeName: string
): KeyValueStore {
  if (!isIdbAvailable()) return memoryKeyValueStore();
  const fallback = memoryKeyValueStore();
  /** 见过一次失败就不再来回撞：坏库 / 缺 store 不该让每个键都付一次超时代价 */
  let broken = false;

  return {
    kind: 'idb',
    async get<T>(key: string) {
      if (!broken) {
        const result = await runIdbTransaction<T>(connection, storeName, 'readonly', (tx, setValue) => {
          const request = tx.objectStore(storeName).get(key);
          request.onsuccess = () => {
            if (request.result !== undefined) setValue(request.result as T);
          };
        });
        if (result.ok && result.value !== null) return result.value;
        if (!result.ok) broken = true;
      }
      return fallback.get<T>(key);
    },
    async getMany<T>(keys: string[]) {
      if (!keys.length) return new Map<string, T>();
      if (!broken) {
        const result = await runIdbTransaction<Map<string, T>>(
          connection,
          storeName,
          'readonly',
          (tx, setValue) => {
            const store = tx.objectStore(storeName);
            const collected = new Map<string, T>();
            keys.forEach((key, index) => {
              const request = store.get(key);
              // 同一事务里的请求按创建顺序触发 success：最后一个回来时 collected 已经全了
              request.onsuccess = () => {
                if (request.result !== undefined) collected.set(key, request.result as T);
                if (index === keys.length - 1) setValue(collected);
              };
            });
          }
        );
        if (result.ok) {
          const out = new Map<string, T>(result.value ?? []);
          const missing = keys.filter((key) => !out.has(key));
          if (!missing.length) return out;
          const rest = await fallback.getMany<T>(missing);
          for (const [key, value] of rest) out.set(key, value);
          return out;
        }
        broken = true;
      }
      return fallback.getMany<T>(keys);
    },
    async put<T>(key: string, value: T) {
      if (!broken) {
        const result = await runIdbTransaction(connection, storeName, 'readwrite', (tx) => {
          tx.objectStore(storeName).put(value, key);
        });
        if (result.ok) return;
        broken = true;
      }
      await fallback.put<T>(key, value);
    },
    async putMany<T>(entries: Array<[string, T]>) {
      if (!entries.length) return;
      if (!broken) {
        const result = await runIdbTransaction(connection, storeName, 'readwrite', (tx) => {
          const store = tx.objectStore(storeName);
          for (const [key, value] of entries) store.put(value, key);
        });
        if (result.ok) return;
        broken = true;
      }
      await fallback.putMany<T>(entries);
    },
    async delete(key: string) {
      if (!broken) {
        const result = await runIdbTransaction(connection, storeName, 'readwrite', (tx) => {
          tx.objectStore(storeName).delete(key);
        });
        if (result.ok) return;
        broken = true;
      }
      await fallback.delete(key);
    },
    async clear() {
      if (!broken) {
        const result = await runIdbTransaction(connection, storeName, 'readwrite', (tx) => {
          tx.objectStore(storeName).clear();
        });
        if (result.ok) return;
        broken = true;
      }
      await fallback.clear();
    }
  };
}