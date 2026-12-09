/**
 * Iconify 客户端（纯逻辑，无 DOM）。
 *
 * 为什么不用 `@iconify/svelte` 之类的包：这里只要三件事——按名字列集合、按关键字搜 id、按 id 拿图形主体。
 * 自己写比引一个带运行时的大包划算，也便于宿主换成自建代理（`baseUrl` / `fetchImpl` 都可注入）。
 *
 * 三个端点：
 * - `GET {base}/collection?prefix=mdi` → 名字表（`uncategorized` + `categories` + `aliases`），浏览模式用
 * - `GET {base}/search?query=&limit=&prefix=` → `{ icons: ["mdi:home", ...], total }`
 * - `GET {base}/{prefix}.json?icons=a,b` → `{ icons: { a: { body, width, height } }, aliases }`
 *
 * 拿 `body` 而不是 `{prefix}/{name}.svg` 的理由：
 * - 一次请求批量拿一屏图标（48 个 = 1 请求而不是 48 个）；
 * - `body` 可以按插入时的尺寸重新包外壳，也可以把 `currentColor` 换成选定颜色；
 * - 预览走 `data:` URI，不额外发请求、不受 CORS 影响。
 *
 * 三层缓存，越靠前越便宜：
 * 1. 进程内 Map（`collectionCache` / `iconCache` / URL 级 `cache`）——同一屏反复渲染零成本；
 * 2. 持久层 `IconCacheStore`（默认内存，插件给 IndexedDB）——刷新、关标签再打开都不用重拉；
 * 3. 网络，带「同 URL 并发合并」，同一屏多个调用方只发一次。
 *
 * 过期策略是「先信旧的、后台不打扰」：过期后仍先返回旧值，同时发一次请求更新；
 * 请求失败就继续用旧值（离线可用）。图形主体按 id 存**原始 body**（`currentColor` 未替换），
 * 颜色在返回时替换，所以换色永远不需要网络。
 */
import { memoryIconCache, type IconCacheStore } from './cache';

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

/** 持久层里带时间戳的三种记录；`ts` 只用于判断是否该刷新 */
export interface CachedCollection {
  prefix: string;
  names: string[];
  total: number;
  ts: number;
}

export interface CachedIcon {
  id: string;
  prefix: string;
  name: string;
  body: string;
  width: number;
  height: number;
  ts: number;
}

export interface CachedSearch {
  ids: string[];
  total: number;
  ts: number;
}

export interface IconCacheTtl {
  /** 名字表几天后重新拉，默认 7 */
  collections?: number;
  /** 图形主体几天后重新拉，默认 30（图形几乎不变） */
  icons?: number;
  /** 搜索结果几天后重新拉，默认 1 */
  search?: number;
}

export interface IconifyClientOptions {
  /** 默认 `https://api.iconify.design`；宿主可指向自建缓存/代理 */
  baseUrl?: string;
  /** 注入 fetch（测试 / 非浏览器环境） */
  fetchImpl?: typeof fetch;
  /** 单次请求超时，默认 12000ms */
  timeoutMs?: number;
  /** 进程内 URL 缓存多少条，默认 200 */
  cacheSize?: number;
  /** 持久缓存后端，默认进程内内存（插件会换成 IndexedDB） */
  store?: IconCacheStore;
  /** 过期时间（天）；过期也会先用旧值再刷新 */
  ttl?: IconCacheTtl;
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
const DAY = 24 * 60 * 60 * 1000;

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
  private readonly store: IconCacheStore;
  private readonly ttl: Required<IconCacheTtl>;
  /** 插入顺序即淘汰顺序（够用的 LRU：命中时重新入队） */
  private readonly cache = new Map<string, unknown>();
  /** 同 URL 正在飞的请求：一屏图标被多处同时要，只发一次 */
  private readonly inflight = new Map<string, Promise<unknown>>();
  /** 集合名表（进程内镜像；mdi 一万多条名字，命中后过滤零成本） */
  private readonly collectionCache = new Map<string, IconCollection>();
  /** 图形主体（**原始 body**，颜色在返回时替换，所以换色不占新条目） */
  private readonly iconCache = new Map<string, IconifyIcon>();

  constructor(options: IconifyClientOptions = {}) {
    this.base = (options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.timeoutMs = options.timeoutMs ?? 12_000;
    this.cacheSize = Math.max(8, options.cacheSize ?? 200);
    this.store = options.store ?? memoryIconCache();
    this.ttl = {
      collections: options.ttl?.collections ?? 7,
      icons: options.ttl?.icons ?? 30,
      search: options.ttl?.search ?? 1
    };
  }

  /** 持久后端标识（`idb` / `memory`），状态栏与调试用 */
  get storage(): string {
    return this.store.kind;
  }

  /** 按关键字搜图标 id；空关键字直接返回空结果，不发请求 */
  async search(query: string, options: { prefix?: string; limit?: number } = {}): Promise<IconifySearchResult> {
    const text = query.trim();
    const limit = Math.min(200, Math.max(1, options.limit ?? 48));
    if (!text) return { ids: [], total: 0, prefix: options.prefix };
    const key = `${options.prefix ?? ''}|${limit}|${text.toLowerCase()}`;
    const stored = await this.store.get<CachedSearch>('search', key);
    const fresh = stored ? isFresh(stored.ts, this.ttl.search) : false;
    if (stored && fresh) return { ids: stored.ids, total: stored.total, prefix: options.prefix };
    try {
      const params = new URLSearchParams({ query: text, limit: String(limit) });
      if (options.prefix) params.set('prefix', options.prefix);
      const payload = await this.getJson<{ icons?: unknown; total?: unknown }>(
        `${this.base}/search?${params.toString()}`
      );
      const ids = Array.isArray(payload.icons)
        ? payload.icons.filter((item): item is string => typeof item === 'string' && parseIconId(item) !== null)
        : [];
      const total = typeof payload.total === 'number' ? payload.total : ids.length;
      await this.store.put<CachedSearch>('search', key, { ids, total, ts: Date.now() });
      return { ids, total, prefix: options.prefix };
    } catch (error) {
      // 过期也能用：离线/接口挂了还留着上次的结果
      if (stored) return { ids: stored.ids, total: stored.total, prefix: options.prefix };
      throw error;
    }
  }

  /**
   * 拉一个集合的**全部图标名**（不含图形主体），用于「默认浏览 + 输入即过滤」。
   * 名字里**含别名**（mdi 有六千多个别名，`home-outline` 这种就是），因为用户按名字找图标时
   * 别名同样是有效入口；`total` 只统计真实图标，避免文案把别名也算成图标。
   */
  async collection(prefix: string): Promise<IconCollection> {
    const key = prefix.trim();
    if (!key) return { prefix: '', names: [], total: 0 };
    const cached = this.collectionCache.get(key);
    if (cached) return cached;

    const stored = await this.store.get<CachedCollection>('collections', key);
    if (stored && isFresh(stored.ts, this.ttl.collections)) {
      return this.rememberCollection({ prefix: stored.prefix, names: stored.names, total: stored.total });
    }
    try {
      const list = await this.fetchCollectionList(key);
      this.rememberCollection(list);
      // 写完再返回：用户刷新页面时刚看过的这一屏不该丢
      await this.store.put<CachedCollection>('collections', key, { ...list, ts: Date.now() });
      return list;
    } catch (error) {
      if (stored) return this.rememberCollection({ prefix: stored.prefix, names: stored.names, total: stored.total });
      throw error;
    }
  }

  /**
   * 批量取图标主体。颜色由我们自己替换 `currentColor`——Iconify 的批量 JSON 端点**不接受**
   * `color` 参数（`/{prefix}.json` 永远回 `fill="currentColor"`，实测如此；那个参数只对单图 `.svg` 有效），
   * 而 `currentColor` 在 `<img>` 里没有继承上下文。
   *
   * 命中顺序：进程内 → 持久层 → 网络；网络失败时有多少给多少（不因为一条取不到就整屏报错）。
   */
  async icons(ids: string[], options: { color?: string } = {}): Promise<IconifyIcon[]> {
    const color = normalizeColor(options.color);
    const wanted: string[] = [];
    for (const raw of ids) {
      const id = raw.trim();
      if (parseIconId(id) && !wanted.includes(id)) wanted.push(id);
    }
    if (!wanted.length) return [];

    const resolved = new Map<string, IconifyIcon>();
    const missing: string[] = [];
    for (const id of wanted) {
      const hit = this.iconCache.get(id);
      if (hit) resolved.set(id, hit);
      else missing.push(id);
    }

    if (missing.length) {
      const persisted = await this.store.getMany<CachedIcon>('icons', missing);
      for (const [id, record] of persisted) {
        const icon: IconifyIcon = {
          id: record.id,
          prefix: record.prefix,
          name: record.name,
          body: record.body,
          width: record.width,
          height: record.height
        };
        this.rememberIcon(icon);
        resolved.set(id, icon);
      }
    }

    const stillMissing = wanted.filter((id) => !resolved.has(id));
    if (stillMissing.length) {
      const fetched = await this.fetchIcons(stillMissing);
      const entries: Array<[string, CachedIcon]> = [];
      const now = Date.now();
      for (const icon of fetched) {
        this.rememberIcon(icon);
        resolved.set(icon.id, icon);
        entries.push([icon.id, { ...icon, ts: now }]);
      }
      if (entries.length) await this.store.putMany<CachedIcon>('icons', entries);
    }

    // 保持入参顺序；颜色在这一步替换，缓存里永远只有一份原始 body
    return ids
      .map((raw) => resolved.get(raw.trim()))
      .filter((icon): icon is IconifyIcon => Boolean(icon))
      .map((icon) => (color ? { ...icon, body: tint(icon.body, color) } : icon));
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

  private async fetchCollectionList(prefix: string): Promise<IconCollection> {
    const payload = await this.getJson<CollectionListPayload>(
      `${this.base}/collection?prefix=${encodeURIComponent(prefix)}`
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
    return { prefix, names, total };
  }

  private async fetchIcons(ids: string[]): Promise<IconifyIcon[]> {
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const parsed = parseIconId(id);
      if (!parsed) continue;
      const list = groups.get(parsed.prefix) ?? [];
      if (!list.includes(parsed.name)) list.push(parsed.name);
      groups.set(parsed.prefix, list);
    }
    const jobs = [...groups].map(([prefix, names]) => this.fetchCollection(prefix, names));
    const settled = await Promise.allSettled(jobs);
    const out: IconifyIcon[] = [];
    let firstError: unknown = null;
    for (const result of settled) {
      if (result.status === 'fulfilled') out.push(...result.value);
      else if (!firstError) firstError = result.reason;
    }
    // 一部分集合失败、另一部分成功：把拿到的交出去，缺的下次会再请求
    if (out.length) return out;
    if (firstError) throw firstError;
    return out;
  }

  private async fetchCollection(prefix: string, names: string[]): Promise<IconifyIcon[]> {
    const params = new URLSearchParams({ icons: names.join(',') });
    const payload = await this.getJson<CollectionPayload>(`${this.base}/${prefix}.json?${params.toString()}`);
    const out: IconifyIcon[] = [];
    for (const name of names) {
      const resolved = resolveBody(payload, name);
      if (!resolved) continue;
      out.push({ id: `${prefix}:${name}`, prefix, name, ...resolved });
    }
    return out;
  }

  /** 网络入口：进程内 LRU + 同 URL 并发合并 */
  private async getJson<T>(url: string): Promise<T> {
    const cached = this.cache.get(url);
    if (cached) {
      this.cache.delete(url);
      this.cache.set(url, cached);
      return cached as T;
    }
    const flying = this.inflight.get(url);
    if (flying) return flying as Promise<T>;
    const task = this.request<T>(url)
      .then((payload) => {
        this.remember(url, payload);
        return payload;
      })
      .finally(() => this.inflight.delete(url));
    this.inflight.set(url, task);
    return task;
  }

  private async request<T>(url: string): Promise<T> {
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
    if (!response.ok) throw new IconifyError(`HTTP ${response.status}`, 'http');
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new IconifyError('返回的不是合法 JSON', 'parse');
    }
    if (!payload || typeof payload !== 'object') throw new IconifyError('返回结构不认识', 'parse');
    return payload as T;
  }

  private remember(url: string, payload: unknown): void {
    if (this.cache.size >= this.cacheSize) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    this.cache.set(url, payload);
  }

  private rememberCollection(list: IconCollection): IconCollection {
    this.collectionCache.set(list.prefix, list);
    return list;
  }

  /** 主体缓存上限按「一屏 48 个 × 若干屏」给 */
  private rememberIcon(icon: IconifyIcon): void {
    if (this.iconCache.size >= 1200) {
      const oldest = this.iconCache.keys().next();
      if (!oldest.done) this.iconCache.delete(oldest.value);
    }
    this.iconCache.set(icon.id, icon);
  }
}

const isFresh = (ts: number, days: number): boolean => Date.now() - ts < days * DAY;

/** `#fff` / `fff` / `#FFFFFF` → `#ffffff`；不给颜色返回 null */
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