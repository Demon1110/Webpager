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
import { iconsPlugin } from '../src/editor/plugins/icons';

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

/** 假 Iconify：`/search` 回两条 id，`/{prefix}.json` 回对应 body，其余 404 */
function makeFetch(): { fetchImpl: typeof fetch; calls: StubRequest[] } {
  const calls: StubRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push({ url });
    if (url.includes('/search?')) {
      return json({ icons: ['mdi:home', 'tabler:home'], total: 1234 });
    }
    const match = /^https:\/\/api\.iconify\.design\/([a-z0-9-]+)\.json\?/.exec(url);
    if (match) {
      return json({
        prefix: match[1],
        width: 24,
        height: 24,
        icons: { home: { body: `<path d="M0 0" data-set="${match[1]}"/>` } }
      });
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

  it('icons 按集合分组请求，结果按入参顺序返回，颜色进 URL', async () => {
    const { fetchImpl, calls } = makeFetch();
    const client = new IconifyClient({ fetchImpl });
    const icons = await client.icons(['tabler:home', 'mdi:home', 'bad-id'], { color: '#FFF' });
    expect(icons.map((icon) => icon.id)).toEqual(['tabler:home', 'mdi:home']);
    expect(icons[1].body).toContain('mdi');
    expect(calls).toHaveLength(2);
    const mdiCall = calls.find((call) => call.url.includes('/mdi.json'))!;
    // `#FFF` 会被展开成 `#ffffff` 再拼进查询串
    expect(new URL(mdiCall.url).searchParams.get('color')).toBe('#ffffff');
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

  it('icons:insert 落成 `<img assetId>`，alt 由素材库确认', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    const nodeId = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:home', size: 20 });
    expect(nodeId).toBeTruthy();
    const node = app.Nodes.get(nodeId!)!;
    expect(node.kind).toBe('element');
    if (node.kind !== 'element') return;
    expect(node.tag).toBe('img');
    expect(node.assetId).toBeTruthy();
    expect(node.attrs?.width).toBe('20');
    const asset = app.Assets.get(node.assetId!)!;
    expect(asset.mime).toBe('image/svg+xml');
    expect(asset.altStatus).toBe('confirmed');
    expect(asset.alt).toBe('home');
  });

  it('插入到当前选中的容器里；选中图片时退回页面根', async () => {
    const { app } = mount(makeFetch().fetchImpl);
    await settle(app);
    const section = app.Nodes.add('section', undefined, undefined, undefined, { classList: ['hero'] })!;
    app.Selection.set(section.id);
    const inside = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:home' });
    expect(app.Nodes.parent(inside!)?.id).toBe(section.id);

    // 选中刚插进去的 img（leaf），下一次应该落到页面根
    app.Selection.set(inside!);
    const outside = await runAsync<string | null>(app, 'icons:insert', { id: 'mdi:home', size: 32 });
    expect(app.Nodes.parent(outside!)?.id).not.toBe(section.id);
  });

  it('面板：回车搜索出结果、点一下插入；重绘后搜索框内容不丢', async () => {
    const { fetchImpl } = makeFetch();
    const { app, host } = mount(fetchImpl);
    await settle(app);
    const pane = await activeIconsPanel(app, host);
    const search = pane.querySelector<HTMLInputElement>('.wp-icons-search')!;
    expect(search).toBeTruthy();

    search.value = 'home';
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => {
      expect(pane.querySelectorAll('.wp-icons-item').length).toBe(2);
    });

    const first = pane.querySelector<HTMLElement>('.wp-icons-item[data-icon="mdi:home"]')!;
    first.click();
    await vi.waitFor(() => {
      expect(app.Nodes.getElements().some((node) => node.tag === 'img')).toBe(true);
    });

    // 左栏重建（同一个节点重新挂回去）后，搜索词与结果都应该还在
    app.setActivePanel('icons');
    const again = host.querySelector<HTMLElement>('[data-panel-custom="icons"]')!;
    expect(again.querySelector<HTMLInputElement>('.wp-icons-search')?.value).toBe('home');
    expect(again.querySelectorAll('.wp-icons-item').length).toBe(2);
  });

  it('搜索失败时面板给出可读提示，不抛到控制台', async () => {
    const failing = (async () => json({}, 503)) as unknown as typeof fetch;
    const { app, host } = mount(failing);
    await settle(app);
    const pane = await activeIconsPanel(app, host);
    const search = pane.querySelector<HTMLInputElement>('.wp-icons-search')!;
    search.value = 'home';
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => {
      expect(pane.querySelector<HTMLElement>('.wp-icons-status')?.dataset.tone).toBe('error');
    });
    expect(pane.querySelector<HTMLElement>('.wp-icons-status')?.textContent).toContain('HTTP 503');
  });
});
