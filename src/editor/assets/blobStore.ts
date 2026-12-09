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
import { openIdbDatabase, runIdbTransaction, type IdbResult } from '../storage/idb';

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
 * `indexedDB` 不可用（隐私模式 / SSR）时静默退回内存后端，宿主无需分支；
 * 事务、连接复用、失败降级交给框架层 `storage/idb.ts`。
 */
export function idbBlobStore(options: IdbBlobStoreOptions = {}): AssetBlobStore {
  if (typeof indexedDB === 'undefined') return memoryBlobStore();

  const dbName = options.dbName ?? 'webpager-assets';
  const blobsName = options.blobs ?? 'blobs';
  const hashesName = options.hashes ?? 'hashes';
  const fallback = memoryBlobStore();
  const connection = openIdbDatabase({
    name: dbName,
    upgrade: (db) => {
      if (!db.objectStoreNames.contains(blobsName)) db.createObjectStore(blobsName, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(hashesName)) db.createObjectStore(hashesName);
    }
  });

  /** 字节与指纹索引必须在**同一个事务**里写，否则可能留下有字节没索引的孤儿 */
  const tx = <T>(
    mode: IDBTransactionMode,
    job: (stores: { blobs: IDBObjectStore; hashes: IDBObjectStore }, setValue: (value: T) => void) => void
  ): Promise<IdbResult<T>> =>
    runIdbTransaction<T>(connection, [blobsName, hashesName], mode, (transaction, setValue) =>
      job(
        { blobs: transaction.objectStore(blobsName), hashes: transaction.objectStore(hashesName) },
        setValue
      )
    );

  const toRecord = (stored: StoredBlob | undefined): AssetBlobRecord | null => {
    if (!stored) return null;
    const bytes = stored.bytes && stored.bytes.byteLength > 0 ? new Uint8Array(stored.bytes) : null;
    return { id: stored.id, hash: stored.hash, mime: stored.mime, fileName: stored.fileName, bytes };
  };

  return {
    kind: 'idb',
    async load(id) {
      const result = await tx<StoredBlob>('readonly', (stores, setValue) => {
        const request = stores.blobs.get(id);
        request.onsuccess = () => {
          if (request.result !== undefined) setValue(request.result as StoredBlob);
        };
      });
      const record = result.ok ? toRecord(result.value ?? undefined) : null;
      return record ?? fallback.load(id);
    },
    async save(record) {
      const payload: StoredBlob = {
        id: record.id,
        hash: record.hash,
        mime: record.mime,
        fileName: record.fileName,
        bytes: record.bytes ? copyBuffer(record.bytes) : null
      };
      const result = await tx('readwrite', (stores) => {
        stores.blobs.put(payload);
        stores.hashes.put(record.id, record.hash);
      });
      if (!result.ok) await fallback.save(record);
    },
    async remove(id) {
      await tx('readwrite', (stores) => {
        stores.blobs.delete(id);
      });
      await fallback.remove(id);
    },
    async findByHash(hash) {
      const result = await tx<string>('readonly', (stores, setValue) => {
        const request = stores.hashes.get(hash);
        request.onsuccess = () => {
          if (typeof request.result === 'string') setValue(request.result);
        };
      });
      if (!result.ok || !result.value) return fallback.findByHash(hash);
      return this.load(result.value);
    },
    async rememberHash(hash, id, mime, fileName) {
      const result = await tx('readwrite', (stores) => {
        stores.hashes.put(id, hash);
      });
      if (!result.ok) await fallback.rememberHash(hash, id, mime, fileName);
    }
  };
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}