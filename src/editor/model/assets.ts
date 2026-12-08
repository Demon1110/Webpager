/**
 * 素材库（图片资产管理器，参考 GrapesJS `Assets`）。
 *
 * 资产数据仍在 `Project.assets`（AssetMeta 表），字节存在宿主内存里（不落工程 JSON）；
 * 这层只做三件事：
 * - 增删查：上传 / 登记 / 列表 / 删除（被节点引用时拒绝删除）；
 * - 预览：字节 → object URL 缓存（销毁时统一 revoke），无字节时退回 `sourceUrl`；
 * - 插入：把资产挂成一个 `<img>` 节点（普通节点，之后照样能选中、改样式、拖拽）。
 */
import type { ImportedAsset } from '../assets/importAsset';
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

export class AssetManager {
  private readonly host: AssetManagerHost;

  constructor(host: AssetManagerHost) {
    this.host = host;
  }

  get length(): number {
    return Object.keys(this.host.getAssets()).length;
  }

  /** 已导入结果（文件 / data URI 走 `importAsset` 之后）入库，可带字节 */
  add(imported: ImportedAsset): AssetMeta {
    return this.register(imported.meta, imported.blob);
  }

  /** 登记一个资产（插件 / 导入管线用），返回写入后的 meta */
  register(meta: AssetMeta, blob: Blob | null = null): AssetMeta {
    const stored: AssetMeta = { ...meta, createdAt: meta.createdAt ?? new Date().toISOString() };
    this.host.commit((assets) => {
      assets[stored.id] = stored;
    });
    if (blob) void this.writeBytes(stored.id, blob);
    return stored;
  }

  /** 直接给字节（用于已经拿到 ArrayBuffer 的场景，比如外链本地化） */
  setBytes(id: string, bytes: Uint8Array): void {
    this.host.setBytes(id, bytes);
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

  /** 删除：仍被节点引用则拒绝（避免图片变空白） */
  remove(id: string): boolean {
    if (!this.has(id)) return false;
    if (this.host.usage(id).count > 0) return false;
    this.host.commit((assets) => {
      delete assets[id];
    });
    this.host.dropBytes(id);
    return true;
  }

  insert(id: string): boolean {
    return this.host.insertNode(id);
  }

  /** 字节写盘（异步 blob → Uint8Array） */
  private async writeBytes(id: string, blob: Blob): Promise<void> {
    try {
      this.host.setBytes(id, new Uint8Array(await blob.arrayBuffer()));
      this.host.refresh?.();
    } catch {
      this.host.notify('素材字节读取失败');
    }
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
