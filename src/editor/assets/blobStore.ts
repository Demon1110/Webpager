/**
 * 素材字节仓库的后端（策略模式：内存 / IndexedDB / 宿主自定义）。
 *
 * 这一层只管「按 id 存字节、按内容指纹找回 id」，不认 `AssetMeta`、不碰 DOM：
 * 元数据仍归工程 JSON（撤销、协作、导出都只看它），字节是**附带的二进制**，
 * 刷新页面后要能重新对上，所以默认落 IndexedDB，而不是留在内存里。
 *
 * 两套 store：
 * - `blobs`：id → { id, hash, mime, bytes }，真正的字节；
 * - `hashes`：hash → id，去重查询窗口（远端模式不存字节，只留这一条索引）。
 */
import type { AssetMime } from '../model/types';

export interface AssetBlobRecord {
  id: string;
  /** 内容指纹，见 `digest.ts` */
  hash: string;
  mime: AssetMime;
  fileName?: string;
  /** 远端模式下只留索引，字节为 null */
  bytes: Uint8Array | null;
}

export interface AssetBlobStore {
  /** 后端标识，调试与文档用 */
  readonly kind: string;
  load(id: string): Promise<AssetBlobRecord | null>;
  save(record: AssetBlobRecord): Promise<void>;
  remove(id: string): Promise<void>;
  /** 按内容指纹找已有记录（可能只有索引、没有字节） */
  findByHash(hash: string): Promise<AssetBlobRecord | null>;
  /** 只记索引不存字节（远端存储上传成功后调用） */
  rememberHash(hash: string, id: string, mime: AssetMime, fileName?: string): Promise<void>;
}

/** 内存后端：隐私模式 / 非浏览器环境兜底，也是测试默认 */
export function memoryBlobStore(seed: AssetBlobRecord[] = []): AssetBlobStore {
  const records = new Map<string, AssetBlobRecord>();
  const hashes = new Map<string, string>();
  for (const record of seed) {
    records.set(record.id, record);
    hashes.set(record.hash, record.id);
  }
  const pick = (id: string): AssetBlobRecord | null => records.get(id) ?? null;

  return {
    kind: 'memory',
    async load(id) {
      return pick(id);
    },
    async save(record) {
      records.set(record.id, record);
      hashes.set(record.hash, record.id);
    },
    async remove(id) {
      const record = records.get(id);
      records.delete(id);
      if (record && hashes.get(record.hash) === id) hashes.delete(record.hash);
    },
    async findByHash(hash) {
      const id = hashes.get(hash);
      return id ? pick(id) : null;
    },
    async rememberHash(hash, id, mime, fileName) {
      hashes.set(hash, id);
      if (!records.has(id)) records.set(id, { id, hash, mime, fileName, bytes: null });
    }
  };
}

export interface IdbBlobStoreOptions {
  /** 库名是**存档契约**：改名等于丢掉用户已有素材，默认不要动 */
  dbName?: string;
  blobs?: string;
  hashes?: string;
}

type StoredBlob = { id: string; hash: string; mime: AssetMime; fileName?: string; bytes: ArrayBuffer | null };

/**
 * IndexedDB 后端：刷新、关标签再打开，素材还在。
 * `indexedDB` 不可用（隐私模式 / SSR）时静默退回内存后端，宿主无需分支。
 */
export function idbBlobStore(options: IdbBlobStoreOptions = {}): AssetBlobStore {
  if (typeof indexedDB === 'undefined') return memoryBlobStore();

  const dbName = options.dbName ?? 'webpager-assets';
  const blobsName = options.blobs ?? 'blobs';
  const hashesName = options.hashes ?? 'hashes';
  const fallback = memoryBlobStore();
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
        if (!conn.objectStoreNames.contains(blobsName)) conn.createObjectStore(blobsName, { keyPath: 'id' });
        if (!conn.objectStoreNames.contains(hashesName)) conn.createObjectStore(hashesName);
      };
      request.onsuccess = () => {
        db = request.result;
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  };

  const tx = async <T>(
    run: (stores: { blobs: IDBObjectStore; hashes: IDBObjectStore | null }) => IDBRequest<T> | null,
    mode: IDBTransactionMode
  ): Promise<T | null> => {
    const conn = await open();
    if (!conn) return null;
    return new Promise<T | null>((resolve) => {
      let result: T | null = null;
      let request: IDBRequest<T> | null = null;
      try {
        const names = conn.objectStoreNames.contains(hashesName) ? [blobsName, hashesName] : [blobsName];
        const transaction = conn.transaction(names, mode);
        request = run({
          blobs: transaction.objectStore(blobsName),
          hashes: transaction.objectStoreNames.contains(hashesName) ? transaction.objectStore(hashesName) : null
        });
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => resolve(null);
        transaction.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
      if (request) request.onsuccess = () => (result = request!.result as T);
    });
  };

  const toRecord = (stored: StoredBlob | undefined): AssetBlobRecord | null => {
    if (!stored) return null;
    const bytes = stored.bytes && stored.bytes.byteLength > 0 ? new Uint8Array(stored.bytes) : null;
    return { id: stored.id, hash: stored.hash, mime: stored.mime, fileName: stored.fileName, bytes };
  };

  return {
    kind: 'idb',
    async load(id) {
      const stored = await tx<StoredBlob>((stores) => stores.blobs.get(id), 'readonly');
      if (stored === null) return fallback.load(id);
      return toRecord(stored);
    },
    async save(record) {
      const payload: StoredBlob = {
        id: record.id,
        hash: record.hash,
        mime: record.mime,
        fileName: record.fileName,
        bytes: record.bytes ? copyBuffer(record.bytes) : null
      };
      const done = await tx((stores) => {
        const request = stores.blobs.put(payload);
        stores.hashes?.put(record.id, record.hash);
        return request;
      }, 'readwrite');
      if (done === null) await fallback.save(record);
    },
    async remove(id) {
      await tx((stores) => {
        const request = stores.blobs.delete(id);
        return request;
      }, 'readwrite');
      await fallback.remove(id);
    },
    async findByHash(hash) {
      const id = await tx<string>((stores) => stores.hashes?.get(hash) ?? null, 'readonly');
      if (!id) return fallback.findByHash(hash);
      return this.load(id);
    },
    async rememberHash(hash, id, mime, fileName) {
      const done = await tx((stores) => stores.hashes?.put(id, hash) ?? null, 'readwrite');
      if (done === null) await fallback.rememberHash(hash, id, mime, fileName);
    }
  };
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}