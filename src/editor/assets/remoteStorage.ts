/**
 * 远端素材存储（策略：宿主接 OSS / S3 / 自家上传接口）。
 *
 * 约定的形状只有一条：给一份字节，还一个公开 URL。
 * 编辑器拿到 URL 后只写进 `AssetMeta.sourceUrl`（`origin: 'url'`），不再把字节留在本地，
 * 于是工程 JSON 与 IndexedDB 都不用装大图——图片由对象存储直出。
 *
 * 为什么不在这里直接做 OSS SDK：签名方式（AK/SK、STS、预签名 PUT、服务端代理）差别太大，
 * 把 SDK 塞进 lib 只会强迫所有宿主背一个用不到的依赖。宿主实现 `upload()` 即可，
 * 想要「给个接口地址就能用」的场景走下面现成的 `httpAssetStorage()`。
 */

export interface RemoteUploadContext {
  /** 预分配的资产 id（想用文件名或 id 拼 key 都可以） */
  id: string;
  fileName: string;
  mime: string;
  /** 内容指纹（SHA-256 / fnv1a），做幂等 key 很合适 */
  hash: string;
}

export interface RemoteAssetStorage {
  /** 上传一份字节，返回可直接 `<img src>` 的公开地址 */
  upload(blob: Blob, context: RemoteUploadContext): Promise<{ url: string }>;
}

export interface HttpAssetStorageOptions {
  /** 上传接口地址（POST multipart/form-data） */
  url: string;
  /** 文件字段名，默认 `file` */
  field?: string;
  /** 额外表单字段（如 `dir`、`bucket`）或每次动态生成（如带签名的 policy） */
  fields?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  /** 额外请求头（如 `Authorization`），支持异步（token 刷新） */
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
  /** 从响应 JSON 里取 URL；默认依次试 `url` / `data.url` / `location` */
  pick?: (json: unknown) => string | null;
  /** 带上 cookie（同域上传接口常用） */
  credentials?: RequestCredentials;
}

function defaultPick(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null;
  const record = json as Record<string, unknown>;
  const direct = record.url ?? record.location;
  if (typeof direct === 'string' && direct) return direct;
  const data = record.data;
  if (data && typeof data === 'object') {
    const nested = (data as Record<string, unknown>).url;
    if (typeof nested === 'string' && nested) return nested;
  }
  return null;
}

async function resolve<T>(value: T | (() => T | Promise<T>)): Promise<T> {
  return typeof value === 'function' ? (value as () => T | Promise<T>)() : value;
}

/**
 * 现成的 HTTP 上传实现：一个接口地址换来一个 URL。
 *
 * ```ts
 * createEditor('#app', {
 *   assets: { remote: httpAssetStorage({ url: '/api/upload', headers: () => ({ Authorization: token }) }) }
 * });
 * ```
 */
export function httpAssetStorage(options: HttpAssetStorageOptions): RemoteAssetStorage {
  const field = options.field ?? 'file';
  return {
    async upload(blob, context) {
      const form = new FormData();
      form.append(field, blob, context.fileName);
      form.append('hash', context.hash);
      form.append('id', context.id);
      const fields = options.fields ? await resolve(options.fields) : {};
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      const headers = options.headers ? await resolve(options.headers) : {};

      const response = await fetch(options.url, {
        method: 'POST',
        body: form,
        headers,
        credentials: options.credentials ?? 'same-origin'
      });
      if (!response.ok) throw new Error(`远端上传失败：HTTP ${response.status}`);

      const text = await response.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        // 接口直接回纯文本 URL 也认
        if (/^https?:\/\//.test(text.trim())) return { url: text.trim() };
      }
      const url = (options.pick ?? defaultPick)(json);
      if (!url) throw new Error('远端上传失败：响应里没有图片地址（可用 pick 指定取值路径）');
      return { url };
    }
  };
}