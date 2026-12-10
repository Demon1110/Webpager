/**
 * 图标插件：Iconify 客户端（纯逻辑）+ 面板与插入流程（真挂 EditorApp，fetch 全部打桩）。
 *
 * 网络一律不打真：`fetchImpl` 是插件的公开选项，测试里换成记录调用的假实现，
 * 顺带断言 URL 参数——这条链路出错时通常不是解析错，而是 `prefix` / `color` 拼错。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import { panelManager } from '../src/editor/ui/panels';
import { IconifyClient, IconifyError, parseIconId } from '../src/editor/plugins/icons/api';
import type { IconCacheArea, IconCacheStore } from '../src/editor/plugins/icons/cache';
import { iconsPlugin } from '../src/editor/plugins/icons';
import { toSvgBody } from '../src/editor/plugins/icons/svg';

const apps: EditorApp[] = [];

// jsdom 没有 blob URL：素材渲染会用到，补一个假的（与 image-replace.test.ts 同款）
if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = vi.fn(() => 'blob:test') as unknown as typeof URL.createObjectURL;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁，忽略
    }
  }
  for (const id of panelManager
    .getPanels()
    .filter((panel) => !panel.builtin)
    .map((panel) => panel.id)) {
    panelManager.removePanel(id);
  }
});

interface StubRequest {
  url: string;
}

/** 假 Iconify：`/collection` 回名字表，`/search` 回两条 id，`/{prefix}.json` 回对应 body */
const MDI_NAMES = ['arrow-left', 'home', 'home-outline', 'menu', 'search', 'user'];

function makeFetch(): { fetchImpl: typeof fetch; calls: StubRequest[] } {
  const calls: StubRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push({ url });
    if (url.includes('/search?')) {
      return json({ icons: ['mdi:home', 'tabler:home'], total: 1234 });
    }
    if (url.includes('/collection?')) {
      return json({
        prefix: new URL(url).searchParams.get('prefix'),
        total: MDI_NAMES.length,
        uncategorized: MDI_NAMES.slice(0, 4),
        categories: { other: MDI_NAMES.slice(4) }
      });
    }
    const match = /^https:\/\/api\.iconify\.design\/([a-z0-9-]+)\.json\?/.exec(url);
    if (match) {
      const names = (new URL(url).searchParams.get('icons') ?? '').split(',').filter(Boolean);
      const icons = Object.fromEntries(
        names.map((name) => [name, { body: `<path fill="currentColor" data-name="${name}" data-set="${match[1]}"/>` }])
      );
      return json({ prefix: match[1], width: 24, height: 24, icons });
    }
    return json({ error: 'not found' }, 404);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function json(body: unknown, status = 200): Response {
  // 不依赖 jsdom 里有没有全局 Response：只用到 ok / status / json 三个成员
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  } as unknown as Response;
}

/** 假持久层：三个区域各一张 Map，语义与 IndexedDB 后端一致 */
function makeStore(): IconCacheStore & { data: Record<IconCacheArea, Map<string, unknown>> } {
  const data: Record<IconCacheArea, Map<string, unknown>> = {
    collections: new Map(),
    icons: new Map(),
    search: new Map()
  };
  return {
    kind: 'fake',
    data,
    async get<T>(area: IconCacheArea, key: string) {
      return (data[area].get(key) as T | undefined) ?? null;
    },
    async getMany<T>(area: IconCacheArea, keys: string[]) {
      const out = new Map<string, T>();
      for (const key of keys) {
        const value = data[area].get(key);
        if (value !== undefined) out.set(key, value as T);
      }
      return out;
    },
    async put<T>(area: IconCacheArea, key: string, value: T) {
      data[area].set(key, value);
    },
    async putMany<T>(area: IconCacheArea, entries: Array<[string, T]>) {
      for (const [key, value] of entries) data[area].set(key, value);
    }
  };
}

function mount(fetchImpl: typeof fetch, options: Record<string, unknown> = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('图标插件测试'), {});
  apps.push(app);
  void app.plugins.activate([iconsPlugin], { icons: { fetchImpl, ...options } });
  return { app, host };
}

/** 让插件初始化（异步）落地 */
async function settle(app: EditorApp): Promise<void> {
  await vi.waitFor(() => {
    expect(app.getPluginRecords().some((record) => record.id === 'icons')).toBe(true);
  });
}

/** 命令注册表只同步执行 `run`：异步命令的结果要再 await 一次 */
async function runAsync<T>(app: EditorApp, id: string, args?: unknown): Promise<T> {
  const outcome = await app.runCommand(id, args);
  expect(outcome.ok).toBe(true);
  return (await outcome.result) as T;
}

async function activeIconsPanel(app: EditorApp, host: HTMLElement): Promise<HTMLElement> {
  app.setActivePanel('icons');
  const pane = host.querySelector<HTMLElement>('[data-panel-custom="icons"]');
  if (!pane) throw new Error('图标面板没挂上');
  return pane;
}

describe('IconifyClient', () => {
  it('parseIconId 只认 `prefix:name`', () => {
    expect(parseIconId('mdi:home')).toEqual({ prefix: 'mdi', name: 'home' });
    expect(parseIconId('  tabler:arrow-left ')).toEqual({ prefix: 'tabler', name: 'arrow-left' });
    expect(parseIconId('home')).toBeNull();
    expect(parseIconId('mdi:')).toBeNull();
    expect(parseIconId('mdi:Home_2')).toBeNull();
  });

  it('search 拼对 query / limit / prefix，空关键字不发请求', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    const result = await client.search('home', { prefix: 'mdi', limit: 12 });
    expect(result.ids).toEqual(['mdi:home', 'tabler:home']);
    expect(result.total).toBe(1234);
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/search');
    expect(url.searchParams.get('query')).toBe('home');
    expect(url.searchParams.get('limit')).toBe('12');
    expect(url.searchParams.get('prefix')).toBe('mdi');

    const before = calls.length;
    expect(await client.search('   ')).toEqual({ ids: [], total: 0, prefix: undefined });
    expect(calls.length).toBe(before);
  });

  it('icons 按集合分组请求，结果按入参顺序返回', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    const icons = await client.icons(['tabler:home', 'mdi:home', 'bad-id'], { color: '#FFF' });
    expect(icons.map((icon) => icon.id)).toEqual(['tabler:home', 'mdi:home']);
    expect(icons[1].body).toContain('mdi');
    expect(calls).toHaveLength(2);
  });

  it('颜色在本地替换 currentColor（批量 JSON 端点不接受 color 参数）', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    const [tinted] = await client.icons(['mdi:home'], { color: '#FFF' });
    // `#FFF` 展开成 `#ffffff`，直接写进 fill
    expect(tinted.body).toContain('fill="#ffffff"');
    expect(tinted.body).not.toContain('currentColor');
    expect(calls[0].url).not.toContain('color=');
    // 不给颜色时保留 currentColor（导出的 SVG 自己定色）
    const [plain] = await client.icons(['mdi:home'], { color: '' });
    expect(plain.body).toContain('currentColor');
  });

  it('别名沿 parent 链解析；缺图标时跳过而不是抛错', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes('.json')) return json({ icons: [] });
      return json({
        width: 16,
        height: 16,
        icons: { 'arrow-right': { body: '<path d="M2 2"/>' } },
        aliases: { 'arrow-left': { parent: 'arrow-right' } }
      });
    }) as unknown as typeof fetch;
    const client = new IconifyClient({ fetchImpl });
    const icons = await client.icons(['mdi:arrow-left', 'mdi:missing']);
    expect(icons).toHaveLength(1);
    expect(icons[0].id).toBe('mdi:arrow-left');
    expect(icons[0].body).toBe('<path d="M2 2"/>');
    expect(icons[0].width).toBe(16);
  });

  it('svg 等比缩放（非方形不拉伸），dataUri 可直接塞 img', () => {
    const client = new IconifyClient({ fetchImpl: makeFetch().fetchImpl });
    const wide = { id: 'mdi:x', prefix: 'mdi', name: 'x', body: '<path/>', width: 48, height: 24 };
    const markup = client.svg(wide, { size: 32 });
    expect(markup).toContain('viewBox="0 0 48 24"');
    expect(markup).toContain('width="64"');
    expect(markup).toContain('height="32"');
    expect(client.dataUri(wide)).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
  });

  it('HTTP 与网络错误都包成 IconifyError', async () => {
    const notFound = new IconifyClient({ fetchImpl: (async () => json({}, 500)) as unknown as typeof fetch });
    await expect(notFound.search('home')).rejects.toBeInstanceOf(IconifyError);
    await expect(notFound.search('home')).rejects.toMatchObject({ code: 'http' });

    const offline = new IconifyClient({
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch
    });
    await expect(offline.search('home')).rejects.toMatchObject({ code: 'network' });
  });

  it('同一请求命中缓存，不重复发', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    await client.search('home');
    await client.search('home');
    expect(calls).toHaveLength(1);
  });

  it('collection 合并 uncategorized / categories / 别名，排序并缓存', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    const list = await client.collection('mdi');
    expect(list.prefix).toBe('mdi');
    expect(list.names).toEqual([...MDI_NAMES].sort());
    expect(list.total).toBe(MDI_NAMES.length);
    await client.collection('mdi');
    expect(calls.filter((call) => call.url.includes('/collection?'))).toHaveLength(1);
  });

  it('图标主体缓存：同参数只请求一次，换色也不再请求（颜色是本地替换的）', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    await client.icons(['mdi:home'], { color: '#111827' });
    await client.icons(['mdi:home'], { color: '#111827' });
    expect(calls).toHaveLength(1);
    const [white] = await client.icons(['mdi:home'], { color: '#ffffff' });
    expect(calls).toHaveLength(1);
    expect(white.body).toContain('fill="#ffffff"');
  });

  it('持久层：第二个客户端（进程内缓存为空）名字表与图形都不再请求', async () => {
    const store = makeStore();
    const first = makeFetch();
    const a = new IconifyClient({ fetchImpl: first.fetchImpl, store });
    await a.collection('mdi');
    await a.icons(['mdi:home', 'mdi:menu'], { color: '#111827' });

    const second = makeFetch();
    const b = new IconifyClient({ fetchImpl: second.fetchImpl, store });
    expect((await b.collection('mdi')).names).toEqual((await a.collection('mdi')).names);
    expect(await b.icons(['mdi:home', 'mdi:menu'])).toHaveLength(2);
    expect(second.calls).toHaveLength(0);
  });

  it('持久层存的是原始 body：换色不新增条目', async () => {
    const store = makeStore();
    const { fetchImpl } = makeFetch();
    const client = new IconifyClient({ fetchImpl, store });
    await client.icons(['mdi:home'], { color: '#111827' });
    await client.icons(['mdi:home'], { color: '#ffffff' });
    const record = store.data.icons.get('mdi:home') as { body: string };
    expect(record).toBeTruthy();
    expect(record.body).toContain('currentColor');
    expect(store.data.icons.size).toBe(1);
  });

  it('过期后用旧值兜底：网络挂了也能列出图标', async () => {
    const store = makeStore();
    const { fetchImpl } = makeFetch();
    const client = new IconifyClient({ fetchImpl, store, ttl: { collections: 1 } });
    await client.collection('mdi');

    // 手动把时间戳推到两天前
    const cached = store.data.collections.get('mdi') as { ts: number };
    cached.ts = Date.now() - 2 * 24 * 60 * 60 * 1000;

    const offline = new IconifyClient({
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch,
      store,
      ttl: { collections: 1 }
    });
    const list = await offline.collection('mdi');
    expect(list.names).toEqual([...MDI_NAMES].sort());
  });

  it('同屏并发请求只发一次（并发合并）', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    const [a, b] = await Promise.all([
      client.icons(['mdi:home'], { color: '#111827' }),
      client.icons(['mdi:home'], { color: '#111827' })
    ]);
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });
});

describe('图标主体 → 内联标记（svg.ts）', () => {
  it('图形原样保留，只去掉自带尺寸（外层 svg 说了算）', () => {
    const body = toSvgBody(
      '<path width="10" height="10" fill="currentColor" d="M0 0h4v4H0z"></path><g stroke="currentColor" stroke-width="2"><circle cx="4" cy="4" r="2"></circle></g>'
    );
    expect(body).toContain('d="M0 0h4v4H0z"');
    expect(body).toContain('fill="currentColor"');
    expect(body).toContain('stroke-width="2"');
    expect(body).toContain('<circle');
    expect(body).not.toContain('width="10"');
    expect(body).not.toContain('height="10"');
  });

  it('脚本 / 事件属性 / 外链一律洗掉；空 body 返回空串', () => {
    const body = toSvgBody('<script>alert(1)</script><path d="M0 0" onclick="alert(2)"></path>');
    expect(body).not.toContain('script');
    expect(body).not.toContain('onclick');
    expect(body).toContain('d="M0 0"');
    expect(toSvgBody('   ')).toBe('');
  });
});

describe('图标插件（面板 + 插入）', () => {
  it('注册面板、命令与顶栏按钮', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    expect(app.getPanel('icons')).not.toBeNull();
    expect(app.commands.has('icons:open')).toBe(true);
    expect(app.commands.has('icons:search')).toBe(true);
    expect(app.commands.has('icons:insert')).toBe(true);
  });

  it('icons:search 命令把关键字透给 Iconify', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    const result = await runAsync<{ ids: string[] }>(app, 'icons:search', { query: 'home' });
    expect(result.ids).toEqual(['mdi:home', 'tabler:home']);
  });

  it('icons:insert 落成一个原生 `<svg>` 节点（惰性子树，不拆子节点、不写内联颜色）', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    const nodeId = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:home', size: 20 });
    expect(nodeId).toBeTruthy();
    const node = app.Nodes.get(nodeId!)!;
    expect(node.kind).toBe('element');
    if (node.kind !== 'element') return;
    expect(node.tag).toBe('svg');
    expect(node.assetId).toBeUndefined();
    expect(node.attrs?.width).toBe('20');
    expect(node.attrs?.height).toBe('20');
    expect(node.attrs?.viewBox).toBe('0 0 24 24');
    // svg 是**最小节点单位**：图形留在 rawHtml 里，children 为 null，不往下拆
    expect(node.children).toBeNull();
    expect(node.rawHtml).toContain('<path');
    // 不塞内联颜色（垃圾 CSS），默认跟随父级文字色
    expect(node.inlineStyle?.color).toBeUndefined();
    expect(node.classList).toEqual(['inline-block', 'align-middle']);
    expect(app.Assets.list()).toHaveLength(0);
  });

  it('颜色只写成 Tailwind text-* 类，不写内联样式', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    const nodeId = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:menu', colorClass: 'text-indigo-500' });
    const node = app.Nodes.get(nodeId!)!;
    if (node.kind !== 'element') return;
    expect(node.classList).toContain('text-indigo-500');
    expect(node.inlineStyle?.color).toBeUndefined();
  });

  it('插入到当前选中的容器里；选中 svg 图标时退回页面根', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    const section = app.Nodes.add('section', undefined, undefined, undefined, { classList: ['hero'] })!;
    app.Selection.set(section.id);
    const inside = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:home' });
    expect(app.Nodes.parent(inside!)?.id).toBe(section.id);

    // 选中刚插进去的 svg（装不下子节点的图形），下一次应该落到页面根
    app.Selection.set(inside!);
    const outside = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:home', size: 32 });
    expect(app.Nodes.parent(outside!)?.id).not.toBe(section.id);
  });

  it('面板：打开即浏览 mdi 全量，输入框本地过滤，点一下插入；重绘后不丢', async () => {
    const { fetchImpl, calls } = makeFetch();
    const { app, host } = mount(fetchImpl);
    await settle(app);
    const pane = await activeIconsPanel(app, host);
    const search = pane.querySelector<HTMLInputElement>('.wp-icons-search')!;
    expect(search).toBeTruthy();

    // 不输入任何东西：一进来就是 mdi 的图标（名字表 + 首屏图形，两次请求）
    await vi.waitFor(() => {
      expect(pane.querySelectorAll('.wp-icons-item').length).toBe(MDI_NAMES.length);
    });
    expect(calls.some((call) => call.url.includes('/collection?prefix=mdi'))).toBe(true);
    expect(calls.some((call) => call.url.includes('/search?'))).toBe(false);

    // 过滤是本地筛，不再发搜索请求
    const before = calls.length;
    search.value = 'home';
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => {
      expect(pane.querySelectorAll('.wp-icons-item').length).toBe(2);
    });
    expect(calls.filter((call) => call.url.includes('/search?'))).toHaveLength(0);
    expect(calls.length - before).toBeLessThanOrEqual(1); // 顶多补拉这一屏图形
    expect(pane.querySelector<HTMLElement>('.wp-icons-status')?.textContent).toContain('命中 2 个');

    const first = pane.querySelector<HTMLElement>('.wp-icons-item[data-icon="mdi:home"]')!;
    // 预览图不能被浏览器原生拖动：那会把 data URI 当「图片文件」拖出去，落点侧可能当成一张空素材
    expect(first.querySelector('img')?.draggable).toBe(false);
    first.click();
    await vi.waitFor(() => {
      expect(app.Nodes.getElements().some((node) => node.tag === 'svg')).toBe(true);
    });

    // 左栏重建（同一个节点重新挂回去）后，过滤词与结果都应该还在
    app.setActivePanel('icons');
    const again = host.querySelector<HTMLElement>('[data-panel-custom="icons"]')!;
    expect(again.querySelector<HTMLInputElement>('.wp-icons-search')?.value).toBe('home');
    expect(again.querySelectorAll('.wp-icons-item').length).toBe(2);
  });

  it('「全部集合」退回服务端搜索', async () => {
    const { fetchImpl, calls } = makeFetch();
    const { app, host } = mount(fetchImpl);
    await settle(app);
    const pane = await activeIconsPanel(app, host);
    const select = pane.querySelector<HTMLSelectElement>('.wp-icons-set')!;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(pane.querySelector<HTMLElement>('.wp-icons-status')?.textContent).toContain('全部集合');
    });
    expect(pane.querySelectorAll('.wp-icons-item')).toHaveLength(0);

    const search = pane.querySelector<HTMLInputElement>('.wp-icons-search')!;
    search.value = 'home';
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => {
      expect(pane.querySelectorAll('.wp-icons-item').length).toBe(2);
    });
    expect(calls.some((call) => call.url.includes('/search?query=home'))).toBe(true);
  });

  it('「再显示」按屏追加，不一次拉全量', async () => {
    const { fetchImpl } = makeFetch();
    // 只显示 2 个一屏，点一次「再显示」变成 4 个
    const { app, host } = mount(fetchImpl, { limit: 2 });
    await settle(app);
    const pane = await activeIconsPanel(app, host);
    await vi.waitFor(() => {
      expect(pane.querySelectorAll('.wp-icons-item').length).toBe(2);
    });
    const more = pane.querySelector<HTMLButtonElement>('.wp-icons-more')!;
    expect(more.hidden).toBe(false);
    more.click();
    await vi.waitFor(() => {
      expect(pane.querySelectorAll('.wp-icons-item').length).toBe(4);
    });
  });

  it('加载失败时面板给出可读提示，不抛到控制台', async () => {
    const failing = (async () => json({}, 503)) as unknown as typeof fetch;
    const { app, host } = mount(failing);
    await settle(app);
    const pane = await activeIconsPanel(app, host);
    await vi.waitFor(() => {
      expect(pane.querySelector<HTMLElement>('.wp-icons-status')?.dataset.tone).toBe('error');
    });
    expect(pane.querySelector<HTMLElement>('.wp-icons-status')?.textContent).toContain('HTTP 503');
  });
});
