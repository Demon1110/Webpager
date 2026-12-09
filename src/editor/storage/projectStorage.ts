/**
 * IndexedDB 后端（单条记录）。
 *
 * 从原来的 `ProjectStorage` 抽出来的：只保留"存取一条记录"这一件事，
 * 防抖、降级提示、状态栏文案都交给 `ProjectStore` 与 `withFallback`，职责不再重叠。
 */
import type { StorageAdapter } from './adapters';
import { memoryAdapter } from './adapters';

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

  let db: IDBDatabase | null = null;
  let memory: T | null = null;

  const open = (): Promise<IDBDatabase | null> => {
    if (db) return Promise.resolve(db);
    return new Promise((resolve) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => {
        db = request.result;
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
    });
  };

  return {
    id: 'idb',
    async load() {
      const conn = await open();
      if (!conn) return memory;
      return new Promise<T | null>((resolve) => {
        const tx = conn.transaction(storeName, 'readonly');
        const request = tx.objectStore(storeName).get(key);
        request.onsuccess = () => resolve(((request.result as T | undefined) ?? memory) ?? null);
        request.onerror = () => resolve(memory);
      });
    },
    async store(data: T) {
      memory = data;
      const conn = await open();
      if (!conn) throw new Error('IndexedDB 不可用');
      await new Promise<void>((resolve, reject) => {
        const tx = conn.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(data, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new Error('IndexedDB 写入失败（配额或隐私模式）'));
      });
    },
    async clear() {
      memory = null;
      const conn = await open();
      if (!conn) return;
      await new Promise<void>((resolve) => {
        const tx = conn.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  };
}
