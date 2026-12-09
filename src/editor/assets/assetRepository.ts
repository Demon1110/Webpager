/**
 * 素材字节仓库（门面）：把「去重 + 落地 + 远传」收在一处。
 *
 * 一次入库做三件事，顺序不能反：
 * 1. 算内容指纹（`contentHash`）——先算才知道是不是同一张图；
 * 2. 查指纹——命中就直接复用已有 id，什么都不写（同一张图反复上传只占一份）；
 * 3. 按配置落地——配了远端就上传换 URL（只记索引不存字节），否则写本地后端。
 *
 * 远端上传失败不让入库失败：退回本地存储，并用 `remoteError` 把原因交给宿主提示，
 * 「先能用」比「必须上传成功」重要。
 */
import { contentHash } from './digest';
import {
  idbBlobStore,
  memoryBlobStore,
  type AssetBlobRecord,
  type AssetBlobStore
} from './blobStore';
import type { RemoteAssetStorage } from './remoteStorage';
import type { AssetMime } from '../model/types';

export interface AssetRepositoryOptions {
  /** 字节后端，默认 IndexedDB（不可用时自动退回内存） */
  store?: AssetBlobStore;
  /** 远端存储；给了就优先上传换 URL */
  remote?: RemoteAssetStorage | null;
}

export interface IngestResult {
  /** 内容指纹 */
  hash: string;
  /** 命中已有素材时给出它的 id（调用方应丢弃新 meta，改用这条） */
  deduped: string | null;
  /** 远端返回的地址（`deduped` 为空且配了远端时才有） */
  url: string | null;
  /** 字节（远端模式下也有：会话内先本地预览，不必等图床回源） */
  bytes: Uint8Array;
  /** 远端上传失败的原因（已退回本地） */
  remoteError: string | null;
}

export interface IngestInput {
  id: string;
  blob: Blob;
  mime: AssetMime;
  fileName: string;
}

/** 会话内缓存上限：字节已在 IndexedDB 里，这里只是省一次异步读，不追求全量 */
const CACHE_LIMIT = 64;

export class AssetRepository {
  private readonly store: AssetBlobStore;
  private readonly remote: RemoteAssetStorage | null;
  /** id → 字节（热缓存；刷新后靠 `load` 回填） */
  private readonly cache = new Map<string, Uint8Array>();
  /** hash → id（进程内索引，省一次 IDB 往返） */
  private readonly hashIndex = new Map<string, string>();
  private hydrating: Promise<number> | null = null;

  constructor(options: AssetRepositoryOptions = {}) {
    this.store = options.store ?? idbBlobStore();
    this.remote = options.remote ?? null;
  }

  /** 当前后端标识（`idb` / `memory` / 宿主自定义） */
  get backend(): string {
    return this.store.kind;
  }

  /** 是否接了远端存储 */
  get hasRemote(): boolean {
    return Boolean(this.remote);
  }

  /** 取字节：热缓存 → 后端；远端独占或索引记录返回 null */
  async load(id: string): Promise<Uint8Array | null> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const record = await this.store.load(id);
    const bytes = record?.bytes ?? null;
    if (bytes && bytes.byteLength) this.remember(id, bytes);
    return bytes;
  }

  /** 同步读热缓存（画布首帧用，拿不到就等下一次 refresh） */
  peek(id: string): Uint8Array | null {
    return this.cache.get(id) ?? null;
  }

  async ingest(input: IngestInput): Promise<IngestResult> {
    const bytes = new Uint8Array(await input.blob.arrayBuffer());
    const hash = await contentHash(bytes);

    const dedupedId = await this.lookup(hash);
    if (dedupedId && dedupedId !== input.id) {
      return { hash, deduped: dedupedId, url: null, bytes, remoteError: null };
    }

    if (this.remote) {
      try {
        const { url } = await this.remote.upload(input.blob, {
          id: input.id,
          fileName: input.fileName,
          mime: input.mime,
          hash
        });
        // 只留索引：字节不落盘，下次刷新按 URL 走图床
        this.hashIndex.set(hash, input.id);
        await this.store.rememberHash(hash, input.id, input.mime, input.fileName);
        this.remember(input.id, bytes);
        return { hash, deduped: null, url, bytes, remoteError: null };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const record: AssetBlobRecord = { id: input.id, hash, mime: input.mime, fileName: input.fileName, bytes };
        await this.store.save(record);
        this.remember(input.id, bytes);
        return { hash, deduped: null, url: null, bytes, remoteError: reason };
      }
    }

    await this.store.save({ id: input.id, hash, mime: input.mime, fileName: input.fileName, bytes });
    this.remember(input.id, bytes);
    return { hash, deduped: null, url: null, bytes, remoteError: null };
  }

  /** 登记一份已存在的字节（外链本地化、协作端收到别人的素材时用） */
  async adopt(id: string, bytes: Uint8Array, mime: AssetMime, fileName: string): Promise<void> {
    const hash = await contentHash(bytes);
    await this.store.save({ id, hash, mime, fileName, bytes });
    this.remember(id, bytes);
  }

  async remove(id: string): Promise<void> {
    this.cache.delete(id);
    for (const [hash, mapped] of this.hashIndex) if (mapped === id) this.hashIndex.delete(hash);
    await this.store.remove(id);
  }

  /** 启动回填：把后端里的字节装回缓存（同名多次调用只跑一次） */
  hydrate(ids: string[]): Promise<number> {
    if (this.hydrating) return this.hydrating;
    this.hydrating = (async () => {
      let loaded = 0;
      for (const id of ids) {
        if (this.cache.has(id)) continue;
        const record = await this.store.load(id);
        if (record?.bytes && record.bytes.byteLength) {
          this.remember(id, record.bytes);
          loaded += 1;
        }
      }
      return loaded;
    })();
    const reset = () => {
      this.hydrating = null;
    };
    void this.hydrating.then(reset, reset);
    return this.hydrating;
  }

  /** 导出前确保这些 id 的字节都在内存里（大图多时导出器按需取） */
  async ensure(ids: string[]): Promise<Record<string, Uint8Array>> {
    const out: Record<string, Uint8Array> = {};
    for (const id of ids) {
      const bytes = await this.load(id);
      if (bytes) out[id] = bytes;
    }
    return out;
  }

  private async lookup(hash: string): Promise<string | null> {
    const local = this.hashIndex.get(hash);
    if (local) return local;
    const record = await this.store.findByHash(hash);
    if (!record) return null;
    this.hashIndex.set(hash, record.id);
    if (record.bytes && record.bytes.byteLength) this.remember(record.id, record.bytes);
    return record.id;
  }

  private remember(id: string, bytes: Uint8Array): void {
    if (this.cache.size >= CACHE_LIMIT && !this.cache.has(id)) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    this.cache.set(id, bytes);
  }
}

/** 测试 / SSR 用的空仓库：不落盘、不上传，行为与内存后端一致 */
export function memoryAssetRepository(): AssetRepository {
  return new AssetRepository({ store: memoryBlobStore() });
}