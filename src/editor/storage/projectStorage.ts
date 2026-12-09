/**
 * IndexedDB 后端（单条记录）。
 *
 * 从原来的 `ProjectStorage` 抽出来的：只保留"存取一条记录"这一件事，
 * 防抖、降级提示、状态栏文案都交给 `ProjectStore` 与 `withFallback`，职责不再重叠。
 */
import type { StorageAdapter } from './adapters';
import { memoryAdapter } from './adapters';
import { openIdbDatabase, runIdbTransaction } from './idb';

export interface IdbAdapterOptions {
  dbName?: string;
  storeName?: string;
  /** 记录键 */
  key?: string;
}

/** IndexedDB 不可用（隐私模式、老浏览器、非浏览器环境）时退回内存后端 */
export function idbAdapter<T>(options: IdbAdapterOptions = {}): StorageAdapter<T> {
  // 库名是**存档契约**，跟着包名一起改会丢掉已有用户的工程，所以固定用 `webpager`
  const dbName = options.dbName ?? 'webpager';
  const storeName = options.storeName ?? 'projects';
  const key = options.key ?? 'current';

  if (typeof indexedDB === 'undefined') return memoryAdapter<T>();

  let memory: T | null = null;
  const connection = openIdbDatabase({
    name: dbName,
    upgrade: (db) => {
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    }
  });
  const run = <R>(
    mode: IDBTransactionMode,
    job: (store: IDBObjectStore, setValue: (value: R) => void) => void
  ) => runIdbTransaction<R>(connection, storeName, mode, (tx, setValue) => job(tx.objectStore(storeName), setValue));

  return {
    id: 'idb',
    async load() {
      const result = await run<T>('readonly', (store, setValue) => {
        const request = store.get(key);
        request.onsuccess = () => {
          if (request.result !== undefined) setValue(request.result as T);
        };
      });
      // 读失败时退回内存里最后写成功的那份，不让画布因为读不到就空白
      if (!result.ok || result.value === null) return memory;
      return result.value;
    },
    async store(data: T) {
      memory = data;
      const result = await run('readwrite', (store) => {
        store.put(data, key);
      });
      if (!result.ok) {
        throw new Error(
          result.reason === 'unavailable' ? 'IndexedDB 不可用' : 'IndexedDB 写入失败（配额或隐私模式）'
        );
      }
    },
    async clear() {
      memory = null;
      await run('readwrite', (store) => {
        store.delete(key);
      });
    }
  };
}
