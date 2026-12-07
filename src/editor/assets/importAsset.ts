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
