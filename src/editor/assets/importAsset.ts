/**
 * 图片导入（§6.4）：位图统一转 webp，长边 ≤1920 且不放大；SVG 原样保留；
 * `data:image/*` 走同一链路。alt 草案 = 文件名去扩展名 → 空，状态 pending。
 */
import type { AssetMime, AssetMeta, AssetOrigin } from '../model/types';
import { newAssetId } from '../model/project';

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_EDGE = 1920;
export const MIN_EDGE = 800;

export interface ImportedAsset {
  meta: AssetMeta;
  blob: Blob | null;
}

function fileNameOf(name: string, mime: AssetMime): string {
  const base = name.replace(/\.[^.]+$/, '') || 'image';
  const ext = mime === 'image/svg+xml' ? 'svg' : 'webp';
  return `${base}.${ext}`;
}

function altDraft(name?: string): string {
  if (!name) return '';
  return name.replace(/\.[^.]+$/, '').slice(0, 120);
}

export function assetMetaFrom(input: {
  name?: string;
  mime: AssetMime;
  width: number;
  height: number;
  bytes: number;
  origin: AssetOrigin;
  sourceUrl?: string;
}): AssetMeta {
  return {
    id: newAssetId(),
    fileName: fileNameOf(input.name ?? 'image', input.mime),
    mime: input.mime,
    width: input.width,
    height: input.height,
    bytes: input.bytes,
    origin: input.origin,
    sourceUrl: input.sourceUrl,
    alt: altDraft(input.name),
    altStatus: 'pending'
  };
}

/** 位图转 webp：长边压到 1920，小于 800px 时不放大 */
export async function importBitmapFile(file: File): Promise<ImportedAsset> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('E-IMG-TOOBIG');
  }
  const bitmap = await createImageBitmap(file);
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > MAX_EDGE ? MAX_EDGE / longest : longest < MIN_EDGE ? 1 : 1;
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('E-RENDER');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
  if (!blob) throw new Error('E-RENDER');

  return {
    meta: assetMetaFrom({
      name: file.name,
      mime: 'image/webp',
      width,
      height,
      bytes: blob.size,
      origin: 'local'
    }),
    blob
  };
}

/** SVG 原样落盘（仍需过剥离链路，见 sanitize） */
export function importSvgFile(file: File): ImportedAsset {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('E-IMG-TOOBIG');
  return {
    meta: assetMetaFrom({
      name: file.name,
      mime: 'image/svg+xml',
      width: 0,
      height: 0,
      bytes: file.size,
      origin: 'local'
    }),
    blob: file
  };
}

/** data:image/* → File 语义，交给上面的分支 */
export async function importDataUri(dataUri: string): Promise<ImportedAsset> {
  const response = await fetch(dataUri);
  const blob = await response.blob();
  const mime: AssetMime = blob.type === 'image/svg+xml' ? 'image/svg+xml' : 'image/webp';
  if (mime === 'image/svg+xml') {
    return {
      meta: assetMetaFrom({ mime, width: 0, height: 0, bytes: blob.size, origin: 'inline' }),
      blob
    };
  }
  const file = new File([blob], 'inline-image', { type: blob.type });
  const imported = await importBitmapFile(file);
  return { ...imported, meta: { ...imported.meta, origin: 'inline' } };
}

/** 只接受 http(s)：`data:` 走 `importDataUri`，其余协议（file:、javascript:）一律拒绝 */
export function isRemoteImageUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const URL_EXT_MIME: Record<string, AssetMime> = {
  svg: 'image/svg+xml',
  png: 'image/webp',
  jpg: 'image/webp',
  jpeg: 'image/webp',
  webp: 'image/webp',
  avif: 'image/webp',
  gif: 'image/webp'
};

/**
 * 链接 → 文件名 / mime。
 *
 * 远端图不做转码（字节不在我们手里），所以这里只**猜**类型：扩展名决定文件名后缀，
 * mime 只用于预览兜底与导出命名，位图统一记 `image/webp` 与本地图保持一致。
 * 带 CDN 参数的 URL（`?w=800&sig=…`）要先把 query 去掉再取最后一段。
 */
export function describeImageUrl(raw: string): { fileName: string; mime: AssetMime; ext: string } {
  const trimmed = raw.trim();
  let path = trimmed;
  try {
    path = new URL(trimmed).pathname;
  } catch {
    // 不是绝对地址时按原样取最后一段
  }
  const last = decodeURIComponent(path.split('/').filter(Boolean).pop() ?? '');
  const matched = /\.([a-z0-9]+)$/i.exec(last);
  const ext = (matched?.[1] ?? 'webp').toLowerCase();
  const mime = URL_EXT_MIME[ext] ?? 'image/webp';
  const base = last.replace(/\.[^.]+$/, '') || 'image';
  const suffix = ext === 'svg' ? 'svg' : ext in URL_EXT_MIME ? ext : 'webp';
  return { fileName: `${base}.${suffix}`, mime, ext };
}

/**
 * 探尺寸：只为了在面板上写「1200×800」，拿不到就记 0。
 * `crossOrigin` 不是 access-control 就不设（设了反而要求图床给 CORS 头），
 * 读尺寸本来也不需要跨域许可。超时不阻塞入库。
 */
export function probeImageSize(url: string, timeoutMs = 4000): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined') return Promise.resolve({ width: 0, height: 0 });
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (size: { width: number; height: number }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(size);
    };
    const timer = window.setTimeout(() => finish({ width: 0, height: 0 }), timeoutMs);
    image.onload = () => finish({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => finish({ width: 0, height: 0 });
    image.src = url;
  });
}

/**
 * 远端链接直接入库：不下载字节，只记 `sourceUrl`。
 *
 * 这是「素材库支持远程素材」的入口——图床/OSS 已经托管了图片，编辑器只保存地址，
 * 工程 JSON 不会膨胀，导出也直接引用该地址（离线要求高时再走外链本地化）。
 */
export async function importImageUrl(
  raw: string,
  options: { probe?: boolean; timeoutMs?: number } = {}
): Promise<ImportedAsset> {
  const url = raw.trim();
  if (!isRemoteImageUrl(url)) throw new Error('E-URL-INVALID');
  const { fileName, mime } = describeImageUrl(url);
  const size = options.probe === false ? { width: 0, height: 0 } : await probeImageSize(url, options.timeoutMs);
  return {
    meta: {
      ...assetMetaFrom({ name: fileName, mime, width: size.width, height: size.height, bytes: 0, origin: 'url', sourceUrl: url }),
      fileName
    },
    blob: null
  };
}
