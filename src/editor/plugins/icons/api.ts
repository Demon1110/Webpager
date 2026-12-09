/**
 * Iconify 客户端（纯逻辑，无 DOM）。
 *
 * 为什么不用 `@iconify/svelte` 之类的包：这里只要两件事——按关键字搜 id、按 id 拿图标主体，
 * 两次 HTTP 就能拼出一个自包含的 `<svg>`。自己写 60 行比引一个带运行时的大包划算，
 * 也便于宿主换成自建代理（`baseUrl` / `fetchImpl` 都可注入）。
 *
 * 两个端点：
 * - `GET {base}/search?query=&limit=&prefix=` → `{ icons: ["mdi:home", ...], total }`
 * - `GET {base}/{prefix}.json?icons=a,b&color=%23111827` → `{ icons: { a: { body, width, height } }, aliases }`
 *
 * 拿 `body` 而不是 `{prefix}/{name}.svg` 的理由：
 * - 一次请求批量拿一屏图标（搜索 48 个 = 48 请求 vs 1 请求）；
 * - `body` 可以按插入时的尺寸重新包外壳，预览和最终产物同一份字形；
 * - 预览走 `data:` URI，不额外发请求、不受 CORS 影响。
 */
export interface IconifyIcon {
  /** 全名，如 `mdi:home` */
  id: string;
  prefix: string;
  name: string;
  /** 图标内部标记（`<path …/>`），不含 `<svg>` 外壳 */
  body: string;
  /** 原始 viewBox 宽高（未缩放） */
  width: number;
  height: number;
}

export interface IconifySearchResult {
  ids: string[];
  /** 该关键字在 Iconify 上的总数（通常远大于 `ids.length`） */
  total: number;
  /** 实际用到的集合前缀，调试用 */
  prefix?: string;
}

export interface IconifyClientOptions {
  /** 默认 `https://api.iconify.design`；宿主可指向自建缓存/代理 */
  baseUrl?: string;
  /** 注入 fetch（测试 / 非浏览器环境） */
  fetchImpl?: typeof fetch;
  /** 单次请求超时，默认 12000ms */
  timeoutMs?: number;
  /** 缓存多少条响应，默认 200（搜索与图标各算一条） */
  cacheSize?: number;
}

export type IconifyErrorCode = 'network' | 'http' | 'parse';

export class IconifyError extends Error {
  constructor(
    message: string,
    readonly code: IconifyErrorCode
  ) {
    super(message);
    this.name = 'IconifyError';
  }
}

const DEFAULT_BASE = 'https://api.iconify.design';
const ICON_ID_RE = /^[a-z0-9-]+:[a-z0-9][a-z0-9-]*$/i;

/** `mdi:home` → `{ prefix: 'mdi', name: 'home' }`；不合法返回 null */
export function parseIconId(id: string): { prefix: string; name: string } | null {
  const trimmed = id.trim();
  if (!ICON_ID_RE.test(trimmed)) return null;
  const [prefix, name] = trimmed.split(':');
  return { prefix, name };
}

interface CollectionPayload {
  width?: number;
  height?: number;
  icons?: Record<string, { body?: string; width?: number; height?: number; hidden?: boolean }>;
  aliases?: Record<string, { parent?: string; width?: number; height?: number }>;
}

export class IconifyClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheSize: number;
  /** 插入顺序即淘汰顺序（够用的 LRU：命中时重新入队） */
  private readonly cache = new Map<string, unknown>();

  constructor(options: IconifyClientOptions = {}) {
    this.base = (options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.cacheSize = Math.max(8, options.cacheSize ?? 200);
  }

  /** 按关键字搜图标 id；空关键字直接返回空结果，不发请求 */
  async search(query: string, options: { prefix?: string; limit?: number } = {}): Promise<IconifySearchResult> {
    const text = query.trim();
    const limit = Math.min(200, Math.max(1, options.limit ?? 48));
    if (!text) return { ids: [], total: 0, prefix: options.prefix };
    const params = new URLSearchParams({ query: text, limit: String(limit) });
    if (options.prefix) params.set('prefix', options.prefix);
    const url = `${this.base}/search?${params.toString()}`;
    const payload = await this.getJson<{ icons?: unknown; total?: unknown }>(url);
    const ids = Array.isArray(payload.icons)
      ? payload.icons.filter((item): item is string => typeof item === 'string' && parseIconId(item) !== null)
      : [];
    const total = typeof payload.total === 'number' ? payload.total : ids.length;
    return { ids, total, prefix: options.prefix };
  }

  /**
   * 批量取图标主体；`color` 会由 API 直接烤进 `fill`（`currentColor` 在 `<img>` 里没有继承上下文）。
   * 请求失败 / 图标不存在都不抛：不存在的那条被跳过，调用方按返回顺序自己对应。
   */
  async icons(ids: string[], options: { color?: string } = {}): Promise<IconifyIcon[]> {
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const parsed = parseIconId(id);
      if (!parsed) continue;
      const list = groups.get(parsed.prefix) ?? [];
      if (!list.includes(parsed.name)) list.push(parsed.name);
      groups.set(parsed.prefix, list);
    }
    const color = normalizeColor(options.color);
    const jobs = [...groups].map(([prefix, names]) => this.fetchCollection(prefix, names, color));
    const payloads = await Promise.all(jobs);
    const byId = new Map<string, IconifyIcon>();
    for (const icon of payloads.flat()) byId.set(icon.id, icon);
    // 保持入参顺序，调用方可以按 id 直接取
    return ids.map((id) => byId.get(id.trim())).filter((icon): icon is IconifyIcon => Boolean(icon));
  }

  /** 拼一份自包含的 SVG 文档（尺寸按 `size` 等比缩放，非方形图标不变形） */
  svg(icon: IconifyIcon, options: { size?: number } = {}): string {
    const size = Math.max(1, Math.round(options.size ?? 24));
    const w = icon.width > 0 ? icon.width : 24;
    const h = icon.height > 0 ? icon.height : 24;
    const width = Math.max(1, Math.round((size * w) / h));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${size}" viewBox="0 0 ${w} ${h}">${icon.body}</svg>`;
  }

  /** 预览用 `data:` 地址（不额外发请求，也不依赖 blob URL 的生命周期） */
  dataUri(icon: IconifyIcon, options: { size?: number } = {}): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(this.svg(icon, options))}`;
  }

  private async fetchCollection(prefix: string, names: string[], color: string | null): Promise<IconifyIcon[]> {
    const params = new URLSearchParams({ icons: names.join(',') });
    if (color) params.set('color', color);
    const url = `${this.base}/${prefix}.json?${params.toString()}`;
    const payload = await this.getJson<CollectionPayload>(url);
    const out: IconifyIcon[] = [];
    for (const name of names) {
      const resolved = resolveBody(payload, name);
      if (!resolved) continue;
      out.push({ id: `${prefix}:${name}`, prefix, name, ...resolved });
    }
    return out;
  }

  private async getJson<T>(url: string): Promise<T> {
    const cached = this.cache.get(url);
    if (cached) {
      this.cache.delete(url);
      this.cache.set(url, cached);
      return cached as T;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: controller.signal, mode: 'cors' });
    } catch (error) {
      const aborted = (error as { name?: string })?.name === 'AbortError';
      throw new IconifyError(aborted ? `请求超时（${this.timeoutMs}ms）` : '网络请求失败', 'network');
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw new IconifyError(`HTTP ${response.status}`, 'http');
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new IconifyError('返回的不是合法 JSON', 'parse');
    }
    if (!payload || typeof payload !== 'object') throw new IconifyError('返回结构不认识', 'parse');
    this.remember(url, payload);
    return payload as T;
  }

  private remember(url: string, payload: unknown): void {
    if (this.cache.size >= this.cacheSize) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(url, payload);
  }
}

/** `#fff` / `fff` / `#FFFFFF` → `%23ffffff`；不给颜色返回 null */
function normalizeColor(color?: string): string | null {
  const raw = (color ?? '').trim().replace(/^#/, '');
  if (!raw) return null;
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    const expanded = raw
      .split('')
      .map((char) => char + char)
      .join('');
    return `#${expanded.toLowerCase()}`;
  }
  return /^[0-9a-f]{6}$/i.test(raw) ? `#${raw.toLowerCase()}` : null;
}

/** 沿着 alias / parent 链找出真正的图形主体（Iconify 里 `arrow-left` 常是 `arrow-right` 的别名） */
function resolveBody(payload: CollectionPayload, name: string): { body: string; width: number; height: number } | null {
  const fallbackW = numberOr(payload.width, 24);
  const fallbackH = numberOr(payload.height, 24);
  let current = name;
  for (let depth = 0; depth < 5; depth += 1) {
    const direct = payload.icons?.[current];
    if (direct?.body) {
      return { body: direct.body, width: numberOr(direct.width, fallbackW), height: numberOr(direct.height, fallbackH) };
    }
    const alias = payload.aliases?.[current];
    if (!alias?.parent) return null;
    current = alias.parent;
  }
  return null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && value > 0 ? value : fallback;
}