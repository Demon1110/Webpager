/**
 * 素材库（图片资产管理器，参考 GrapesJS `Assets`）。
 *
 * 分成两层：
 * - 元数据在 `Project.assets`（`AssetMeta` 表），跟着工程 JSON 走（撤销 / 协作 / 导出都看它）；
 * - 字节在 `AssetRepository`（默认 IndexedDB，按内容指纹去重，可切远端 OSS）。
 *
 * 这层负责编排：新增（含去重与远传）、URL 素材、列表、预览地址、引用保护、插入节点。
 * 刷新后字节由宿主的 `hydrate()` 从前端仓库回填——**素材不再只活在内存里**。
 */
import type { ImportedAsset } from '../assets/importAsset';
import { importImageUrl } from '../assets/importAsset';
import type { AssetRepository } from '../assets/assetRepository';
import type { AssetMeta, AssetMime } from './types';

export interface AssetUsage {
  /** 引用该资产的节点数（跨全部页面） */
  count: number;
  /** 节点 id 列表（截断到前 20 个，面板提示用） */
  nodeIds: string[];
}

export interface AssetManagerHost {
  getAssets(): Record<string, AssetMeta>;
  /** 资产表整体提交（撤销 / 持久化 / 重绘由宿主负责） */
  commit(mutate: (assets: Record<string, AssetMeta>) => void): void;
  setBytes(id: string, bytes: Uint8Array): void;
  getBytes(id: string): Uint8Array | null;
  /** 清掉内存字节与 object URL（删素材时） */
  dropBytes(id: string): void;
  /** 把资产插成 `<img>` 节点，返回是否成功 */
  insertNode(id: string): boolean;
  usage(id: string): AssetUsage;
  notify(text: string): void;
  /** 字节异步到位后请求宿主刷新缩略图 / 画布（可选） */
  refresh?(): void;
}

export interface AssetUpdate {
  alt?: string;
  altStatus?: AssetMeta['altStatus'];
  fileName?: string;
}

/** 入库结果：`deduped` 为真时 `asset` 是已有的那条记录 */
export interface AssetAddResult {
  asset: AssetMeta;
  deduped: boolean;
  /** 远端存储返回的地址（没接远端时为空） */
  url: string | null;
}

export class AssetManager {
  private readonly host: AssetManagerHost;
  /** 字节仓库：为空表示宿主没接（插件自建实例 / 纯内存） */
  private readonly repository: AssetRepository | null;
  /** 正在回填，避免启动与导入各触发一次全量读 */
  private hydrating: Promise<number> | null = null;

  constructor(host: AssetManagerHost, repository: AssetRepository | null = null) {
    this.host = host;
    this.repository = repository;
  }

  get length(): number {
    return Object.keys(this.host.getAssets()).length;
  }

  /** 字节后端标识（`idb` / `memory`），状态栏与调试用 */
  get storage(): string {
    return this.repository?.backend ?? 'memory';
  }

  /**
   * 新增素材（文件 / data URI 已过 `importAsset`）。
   *
   * 同一份字节重复入库会被内容指纹拦下：返回已有那条，`deduped: true`，
   * 新 id 一个字节都不写——这是「拖两次同一张图」最常见的浪费。
   */
  async add(imported: ImportedAsset): Promise<AssetAddResult> {
    const meta: AssetMeta = { ...imported.meta, createdAt: imported.meta.createdAt ?? new Date().toISOString() };
    // 零字节又没外链地址 = 一张永远显示不出来的空图：入库只会在面板里留个空白瓦片，
    // 在画布上留个破图标。宁可当场失败，也不要它悄悄进工程。
    const blob = imported.blob && imported.blob.size > 0 ? imported.blob : null;
    if (!blob && !meta.sourceUrl) throw new Error('素材内容为空：没有可用的图片字节');
    if (!blob || !this.repository) {
      return { asset: this.register(meta, blob), deduped: false, url: null };
    }

    const result = await this.repository.ingest({
      id: meta.id,
      blob,
      mime: meta.mime,
      fileName: meta.fileName
    });

    if (result.deduped) {
      const existing = this.get(result.deduped);
      if (existing) {
        this.host.setBytes(existing.id, result.bytes);
        this.host.notify('这张图已在素材库（按内容去重）');
        return { asset: existing, deduped: true, url: existing.sourceUrl ?? null };
      }
    }

    if (result.url) {
      meta.origin = 'url';
      meta.sourceUrl = result.url;
      meta.localized = false;
    }
    if (result.remoteError) {
      this.host.notify(`远端上传失败，已存在本地：${result.remoteError}`);
    }
    this.host.setBytes(meta.id, result.bytes);
    this.host.commit((assets) => {
      assets[meta.id] = meta;
    });
    this.host.refresh?.();
    return { asset: meta, deduped: false, url: result.url };
  }

  /**
   * 远端链接入库：只记地址，不下载字节。
   * 同一个地址重复添加按 `sourceUrl` 去重（内容哈希需要字节，链接模式下拿不到）。
   */
  async addUrl(raw: string, options: { probe?: boolean } = {}): Promise<AssetAddResult> {
    const url = raw.trim();
    if (!url) throw new Error('链接为空：先粘贴一个图片地址');
    // data URI 不是「远端素材」：它没有地址可回源，存进工程只会把 JSON 撑大，缩略图也画不出来
    if (/^data:/i.test(url)) throw new Error('data: 开头的内联数据不能当链接素材，请上传文件或填 http(s) 地址');
    const existing = this.list().find((asset) => asset.sourceUrl === url);
    if (existing) {
      this.host.notify('这个链接已在素材库');
      return { asset: existing, deduped: true, url };
    }
    const imported = await importImageUrl(url, { probe: options.probe, timeoutMs: 1200 });
    const meta: AssetMeta = { ...imported.meta, createdAt: new Date().toISOString() };
    this.host.commit((assets) => {
      assets[meta.id] = meta;
    });
    this.host.refresh?.();
    return { asset: meta, deduped: false, url };
  }

  /** 登记一个资产（插件 / 导入管线用），返回写入后的 meta；带字号时一并落盘 */
  register(meta: AssetMeta, blob: Blob | null = null): AssetMeta {
    const stored: AssetMeta = { ...meta, createdAt: meta.createdAt ?? new Date().toISOString() };
    this.host.commit((assets) => {
      assets[stored.id] = stored;
    });
    if (blob) void this.writeBytes(stored, blob);
    return stored;
  }

  /** 直接给字节（用于已经拿到 ArrayBuffer 的场景，比如外链本地化） */
  setBytes(id: string, bytes: Uint8Array): void {
    this.host.setBytes(id, bytes);
    void this.repository?.adopt(id, bytes, this.get(id)?.mime ?? 'image/webp', this.get(id)?.fileName ?? id);
  }

  get(id: string): AssetMeta | null {
    return this.host.getAssets()[id] ?? null;
  }

  has(id: string): boolean {
    return Boolean(this.get(id));
  }

  /** 新的在前（按 createdAt，缺省按原始登记顺序） */
  list(): AssetMeta[] {
    const values = Object.values(this.host.getAssets());
    return values.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  /** 预览地址：内存字节 → object URL；没有字节时退回外链地址；都没有则空串 */
  src(id: string): string {
    const asset = this.get(id);
    if (!asset) return '';
    const cached = this.host.getBytes(id);
    if (cached && cached.byteLength) return this.previewUrl(id);
    return asset.sourceUrl ?? '';
  }

  usage(id: string): AssetUsage {
    return this.host.usage(id);
  }

  /** 改 alt / 文件名（altStatus 一起改，避免再落到“待确认”） */
  update(id: string, patch: AssetUpdate): boolean {
    const asset = this.get(id);
    if (!asset) return false;
    const next: AssetMeta = {
      ...asset,
      ...(patch.alt !== undefined ? { alt: patch.alt } : {}),
      ...(patch.altStatus !== undefined ? { altStatus: patch.altStatus } : {}),
      ...(patch.fileName !== undefined && patch.fileName.trim() ? { fileName: patch.fileName.trim() } : {})
    };
    if (next.alt !== asset.alt && patch.altStatus === undefined) next.altStatus = 'confirmed';
    this.host.commit((assets) => {
      assets[id] = next;
    });
    return true;
  }

  /** 删除：仍被节点引用则拒绝（避免图片变空白）；字节与指纹索引一起清 */
  remove(id: string): boolean {
    if (!this.has(id)) return false;
    if (this.host.usage(id).count > 0) return false;
    this.host.commit((assets) => {
      delete assets[id];
    });
    this.host.dropBytes(id);
    void this.repository?.remove(id);
    return true;
  }

  insert(id: string): boolean {
    return this.host.insertNode(id);
  }

  /**
   * 把仓库里的字节装回宿主内存（启动 / 导入工程后调用）。
   *
   * 只回填「本地有字节」或「外链已本地化」的素材：纯外链图（`origin: 'url'` 且未本地化）
   * 本来就该走 URL，读一遍 IndexedDB 只是浪费。
   */
  hydrate(): Promise<number> {
    if (!this.repository) return Promise.resolve(0);
    if (this.hydrating) return this.hydrating;
    const ids = Object.values(this.host.getAssets())
      .filter((asset) => !(asset.origin === 'url' && !asset.localized))
      .filter((asset) => {
        const cached = this.host.getBytes(asset.id);
        return !cached || !cached.byteLength;
      })
      .map((asset) => asset.id);
    if (!ids.length) return Promise.resolve(0);
    this.hydrating = this.repository.hydrate(ids).then((loaded) => {
      for (const id of ids) {
        const bytes = this.repository!.peek(id);
        if (bytes) this.host.setBytes(id, bytes);
      }
      if (loaded) this.host.refresh?.();
      return loaded;
    });
    const reset = () => {
      this.hydrating = null;
    };
    void this.hydrating.then(reset, reset);
    return this.hydrating;
  }

  /** 字节写盘（异步 blob → Uint8Array），经由仓库做去重与远端上传 */
  private async writeBytes(meta: AssetMeta, blob: Blob): Promise<void> {
    if (!this.repository) return;
    try {
      const result = await this.repository.ingest({
        id: meta.id,
        blob,
        mime: meta.mime as AssetMime,
        fileName: meta.fileName
      });
      if (result.deduped) return;
      this.host.setBytes(meta.id, result.bytes);
      if (result.url) this.updateSource(meta.id, result.url);
      this.host.refresh?.();
    } catch {
      this.host.notify('素材字节读取失败');
    }
  }

  /** 远端上传完成后补 `sourceUrl`（不重建节点，画布预览已用本地字节） */
  private updateSource(id: string, url: string): void {
    const asset = this.get(id);
    if (!asset || asset.sourceUrl === url) return;
    this.host.commit((assets) => {
      assets[id] = { ...asset, origin: 'url', sourceUrl: url, localized: false };
    });
  }

  /** 由宿主注入的预览地址解析 */
  previewUrl: (id: string) => string = () => '';

  /** 允许宿主绑定自己的预览实现（object URL 缓存是宿主的事） */
  bindPreview(resolver: (id: string) => string): void {
    this.previewUrl = resolver;
  }
}

/** 上传类型判定：只有这几种 mime 允许入库 */
export const ASSET_MIMES: AssetMime[] = ['image/webp', 'image/svg+xml'];