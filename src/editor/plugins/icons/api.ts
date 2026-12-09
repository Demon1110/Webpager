/**
 * Iconify 客户端（纯逻辑，无 DOM）。
 *
 * 为什么不用 `@iconify/svelte` 之类的包：这里只要两件事——按关键字搜 id、按 id 拿图标主体，
 * 两次 HTTP 就能拼出一个自包含的 `<svg>`。自己写 60 行比引一个带运行时的大包划算，
 * 也便于宿主换成自建代理（`baseUrl` / `fetchImpl` 都可注入）。
 *
 * 两个端点：
 * - `GET {base}/search?query=&limit=&prefix=` → `{ icons: ["mdi:home", ...], total }`
 * - `GET {base}/collection?prefix=mdi` → 名字表（`uncategorized` + `categories` + `aliases`），浏览模式用
 * - `GET {base}/{prefix}.json?icons=a,b` → `{ icons: { a: { body, width, height } }, aliases }`
 *
 * 拿 `body` 而不是 `{prefix}/{name}.svg` 的理由：
 * - 一次请求批量拿一屏图标（搜索 48 个 = 48 请求 vs 1 请求）；
 * - `body` 可以按插入时的尺寸重新包外壳，也可以把 `currentColor` 换成选定颜色；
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

export interface IconCollection {
  prefix: string;
  /** 可搜索的名字（含别名，按字母序） */
  names: string[];
  /** 该集合的真实图标数（别名不计入；面板文案用它） */
  total: number;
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

/** `GET /collection?prefix=` 的返回：名字分散在 `uncategorized` 与各 `categories` 里 */
interface CollectionListPayload {
  prefix?: string;
  total?: number;
  uncategorized?: unknown;
  categories?: Record<string, unknown>;
  aliases?: Record<string, unknown>;
}

const ICON_NAME_RE = /^[a-z0-9][a-z0-9-]*$/i;

const isIconName = (name: string): boolean => ICON_NAME_RE.test(name);

export class IconifyClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheSize: number;
  /** 插入顺序即淘汰顺序（够用的 LRU：命中时重新入队） */
  private readonly cache = new Map<string, unknown>();
  /** 集合名表（mdi 七千多个名字 + 别名只拉一次；名字表很大且很稳定，不设上限） */
  private readonly collectionCache = new Map<string, IconCollection>();
  /** 已取过的主体，key = `id@color`；过滤时反复筛同一批图标不用再请求 */
  private readonly iconCache = new Map<string, IconifyIcon>();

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
   * 拉一个集合的**全部图标名**（不含图形主体），用于「默认浏览 + 输入即过滤」。
   * `GET {base}/collection?prefix=mdi` 只回名字（mdi 七千多个约 100KB），
   * 图形按当前可见的那一屏再批量取，不在打开面板时把整个集合的字节拉下来。
   *
   * 名字里**含别名**（mdi 有六千多个别名，`home-outline` 这种就是），因为用户按名字找图标时
   * 别名同样是有效入口；`total` 只统计真实图标，避免文案把别名也算成图标。
   */
  async collection(prefix: string): Promise<IconCollection> {
    const key = prefix.trim();
    if (!key) return { prefix: '', names: [], total: 0 };
    const cached = this.collectionCache.get(key);
    if (cached) return cached;
    const payload = await this.getJson<CollectionListPayload>(
      `${this.base}/collection?prefix=${encodeURIComponent(key)}`
    );
    const names: string[] = [];
    const push = (list: unknown, accept: (name: string) => boolean): void => {
      if (!Array.isArray(list)) return;
      for (const item of list) {
        if (typeof item === 'string' && accept(item) && !names.includes(item)) names.push(item);
      }
    };
    push(payload.uncategorized, isIconName);
    if (payload.categories && typeof payload.categories === 'object') {
      for (const list of Object.values(payload.categories)) push(list, isIconName);
    }
    if (payload.aliases && typeof payload.aliases === 'object') push(Object.keys(payload.aliases), isIconName);
    names.sort();
    const total = typeof payload.total === 'number' && payload.total > 0 ? payload.total : names.length;
    const result: IconCollection = { prefix: key, names, total };
    this.collectionCache.set(key, result);
    return result;
  }

  /**
   * 批量取图标主体。请求失败 / 图标不存在都不抛：不存在的那条被跳过，调用方按返回顺序自己对应。
   *
   * 颜色由我们自己替换 `currentColor`——Iconify 的批量 JSON 端点**不接受** `color` 参数
   * （`/{prefix}.json` 永远回 `fill="currentColor"`，实测如此；那个参数只对单图 `.svg` 有效），
   * 而 `currentColor` 在 `<img>` 里没有继承上下文。所以请求不带颜色，落地前按 `id + 颜色` 换 fill。
   *
   * 主体按「id + 颜色」缓存：过滤时反复筛同一批图标不再重复请求，换颜色才重新生成。
   */
  async icons(ids: string[], options: { color?: string } = {}): Promise<IconifyIcon[]> {
    const color = normalizeColor(options.color);
    const cacheKey = (id: string): string => `${id}@${color ?? ''}`;
    const groups = new Map<string, string[]>();
    for (const raw of ids) {
      const id = raw.trim();
      const parsed = parseIconId(id);
      if (!parsed || this.iconCache.has(cacheKey(id))) continue;
      const list = groups.get(parsed.prefix) ?? [];
      if (!list.includes(parsed.name)) list.push(parsed.name);
      groups.set(parsed.prefix, list);
    }
    if (groups.size) {
      const jobs = [...groups].map(([prefix, names]) => this.fetchCollection(prefix, names));
      const payloads = await Promise.all(jobs);
      for (const icon of payloads.flat()) {
        this.rememberIcon(cacheKey(icon.id), {
          ...icon,
          body: color ? tint(icon.body, color) : icon.body
        });
      }
    }
    // 保持入参顺序，调用方可以按 id 直接取
    return ids
      .map((id) => this.iconCache.get(cacheKey(id.trim())))
      .filter((icon): icon is IconifyIcon => Boolean(icon));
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

  private async fetchCollection(prefix: string, names: string[]): Promise<IconifyIcon[]> {
    const params = new URLSearchParams({ icons: names.join(',') });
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

  /** 主体缓存上限按「一屏 48 个 × 若干屏」给，够切几个颜色来回翻 */
  private rememberIcon(key: string, icon: IconifyIcon): void {
    if (this.iconCache.size >= 1200) {
      const oldest = this.iconCache.keys().next();
      if (!oldest.done) this.iconCache.delete(oldest.value);
    }
    this.iconCache.set(key, icon);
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

/** 把 `currentColor` 换成具体颜色（图标主体里 `fill` / `stroke` 都这么写） */
function tint(body: string, color: string): string {
  return body.replace(/currentColor/gi, color);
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