/**
 * 外链图片本地化：导出前把 `http(s)://` 的 <img src> 抓成本工程 assets 字节，
 * 让 site.zip 离线打开也能显示图片。
 *
 * 只做两件事：收集目标节点、抓取并转成本工程的 AssetMeta + Blob。
 * 落盘 / 发 patch / 记失败原因由 app 负责（那边才有 commit 与撤销栈）。
 */
import { findNode, pathOf } from '../model/project';
import type { AssetMeta, Node, Project } from '../model/types';
import { importBitmapFile, importSvgFile } from './importAsset';

export interface ExternalImageTarget {
  pageId: string;
  nodeId: string;
  /** 从页面根到该节点的 id 链，直接喂给 replace patch */
  path: string[];
  src: string;
}

/** 单次导出的抓取上限，超出留原 URL 并进提醒 */
export const MAX_LOCALIZE_IMAGES = 12;
export const LOCALIZE_TIMEOUT_MS = 12_000;

export function isExternalUrl(value: string | undefined): boolean {
  return typeof value === 'string' && /^https?:\/\/\S+/i.test(value.trim());
}

function walk(node: Node, pageId: string, root: Node, out: ExternalImageTarget[]): void {
  if (node.kind === 'text') return;
  if (node.tag === 'img' && !node.assetId && isExternalUrl(node.attrs.src)) {
    const path = pathOf(root, node.id);
    if (path) out.push({ pageId, nodeId: node.id, path, src: node.attrs.src.trim() });
  }
  for (const child of node.children ?? []) walk(child, pageId, root, out);
  for (const list of Object.values(node.slots ?? {})) {
    for (const child of list) walk(child, pageId, root, out);
  }
}

export function collectExternalImages(project: Project): ExternalImageTarget[] {
  const out: ExternalImageTarget[] = [];
  for (const page of project.pages) walk(page.root, page.id, page.root, out);
  return out;
}

/**
 * 这批目标里第一句作者自己写的 alt。
 *
 * 粘贴过来的 HTML 常带 `alt="hero"`：那就是作者的描述，本地化时应当认下来
 * （否则资产落到「待确认」，导出会被 E-ALT 拦住，用户还得重填一遍）。
 */
export function authoredAlt(project: Project, targets: ExternalImageTarget[]): string {
  for (const target of targets) {
    const page = project.pages.find((item) => item.id === target.pageId);
    const node = page ? findNode(page.root, target.nodeId) : null;
    const alt = node && node.kind === 'element' ? (node.attrs['alt'] ?? '').trim() : '';
    if (alt) return alt;
  }
  return '';
}

export interface LocalizedImage {
  meta: AssetMeta;
  blob: Blob;
}

export type LocalizeOutcome = { ok: true; asset: LocalizedImage } | { ok: false; reason: string };

function fileNameFor(src: string, fallback: string): string {  try {
    const url = new URL(src, 'http://localhost/');
    const base = url.pathname.split('/').filter(Boolean).pop();
    if (base) return decodeURIComponent(base).slice(0, 120);
  } catch {
    // 忽略，用兜底名
  }
  return fallback;
}

/** 抓成功的外链图：origin 仍是 url（画布继续远程预览），但标记已本地化，导出走 assets/ */
function localizedMeta(meta: AssetMeta, src: string): AssetMeta {
  return { ...meta, origin: 'url', sourceUrl: src, localized: true };
}

/**
 * 抓一张外链图并转成工程素材。
 * 失败（CORS / 404 / 超时 / 不是图片）返回原因，调用方保留原 URL。
 */
export async function fetchExternalImage(src: string, index = 0): Promise<LocalizeOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOCALIZE_TIMEOUT_MS);
  try {
    const response = await fetch(src, { mode: 'cors', credentials: 'omit', signal: controller.signal });
    if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
    const blob = await response.blob();
    if (!/^image\/[a-z0-9.+-]+$/i.test(blob.type)) {
      return { ok: false, reason: `不是图片（${blob.type || '未知类型'}）` };
    }
    const name = fileNameFor(src, `remote-${index}`);
    const file = new File([blob], name, { type: blob.type });
    if (blob.type === 'image/svg+xml') {
      const imported = importSvgFile(file);
      if (!imported.blob) return { ok: false, reason: 'SVG 读取失败' };
      return { ok: true, asset: { meta: localizedMeta(imported.meta, src), blob: imported.blob } };
    }
    const imported = await importBitmapFile(file);
    if (!imported.blob) return { ok: false, reason: '位图转码失败' };
    return { ok: true, asset: { meta: localizedMeta(imported.meta, src), blob: imported.blob } };
  } catch (error) {
    const name = (error as { name?: string })?.name;
    return {
      ok: false,
      reason: name === 'AbortError' ? '抓取超时' : `抓取失败（跨域或网络不可达）`
    };
  } finally {
    clearTimeout(timer);
  }
}

