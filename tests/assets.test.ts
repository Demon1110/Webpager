/**
 * 素材库（Assets）烟测：AssetManager 语义 + 与 EditorApp 的接线（面板、插入节点、引用保护）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { AssetManager, type AssetManagerHost } from '../src/editor/model/assets';
import { createElementNode, createEmptyProject } from '../src/editor/model/project';
import type { AssetMeta } from '../src/editor/model/types';

const apps: EditorApp[] = [];

// jsdom 不带 object URL，补一对最小实现，避免宿主缓存代码抛错
if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = vi.fn(() => 'blob:test') as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
}

function meta(id: string, patch: Partial<AssetMeta> = {}): AssetMeta {
  return {
    id,
    fileName: `${id}.webp`,
    mime: 'image/webp',
    width: 640,
    height: 480,
    bytes: 2048,
    origin: 'local',
    alt: id,
    altStatus: 'confirmed',
    ...patch
  };
}

function fakeHost(overrides: Partial<AssetManagerHost> = {}) {
  const assets: Record<string, AssetMeta> = {};
  const host: AssetManagerHost = {
    getAssets: () => assets,
    commit: (mutate) => mutate(assets),
    setBytes: vi.fn(),
    getBytes: () => null,
    dropBytes: vi.fn(),
    insertNode: () => true,
    usage: () => ({ count: 0, nodeIds: [] }),
    notify: vi.fn(),
    ...overrides
  };
  return { assets, host };
}

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('素材库烟测'), {});
  apps.push(app);
  return { app, host };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 忽略
    }
  }
});

describe('AssetManager', () => {
  it('register 补 createdAt，list 新的在前', () => {
    const { host } = fakeHost();
    const mgr = new AssetManager(host);
    mgr.register(meta('a', { createdAt: '2026-01-01T00:00:00.000Z' }));
    const b = mgr.register(meta('b'));
    expect(b.createdAt).toBeTruthy();
    expect(mgr.list().map((item) => item.id)).toEqual(['b', 'a']);
    expect(mgr.length).toBe(2);
  });

  it('src：有字节走 previewUrl，无字节退回 sourceUrl', () => {
    const { host } = fakeHost({
      getBytes: (id) => (id === 'a' ? new Uint8Array([1, 2]) : null)
    });
    const mgr = new AssetManager(host);
    mgr.bindPreview((id) => `blob:${id}`);
    mgr.register(meta('a'));
    mgr.register(meta('b', { sourceUrl: 'https://cdn.test/b.png' }));
    expect(mgr.src('a')).toBe('blob:a');
    expect(mgr.src('b')).toBe('https://cdn.test/b.png');
    expect(mgr.src('missing')).toBe('');
  });

  it('remove：被引用时拒绝，无引用时删掉并清字节', () => {
    const { assets, host } = fakeHost({ usage: (id) => ({ count: id === 'used' ? 1 : 0, nodeIds: [] }) });
    const mgr = new AssetManager(host);
    mgr.register(meta('used'));
    mgr.register(meta('free'));
    expect(mgr.remove('used')).toBe(false);
    expect(mgr.remove('free')).toBe(true);
    expect(assets.free).toBeUndefined();
    expect(host.dropBytes).toHaveBeenCalledWith('free');
    expect(mgr.remove('missing')).toBe(false);
  });

  it('update：改 alt 自动置 confirmed，空文件名忽略', () => {
    const { assets, host } = fakeHost();
    const mgr = new AssetManager(host);
    mgr.register(meta('a', { altStatus: 'pending', alt: 'old' }));
    mgr.update('a', { alt: '新描述', fileName: '  ' });
    expect(assets.a.alt).toBe('新描述');
    expect(assets.a.altStatus).toBe('confirmed');
    expect(assets.a.fileName).toBe('a.webp');
    expect(mgr.update('missing', { alt: 'x' })).toBe(false);
  });

  it('零字节文件不入库：面板里不留空白瓦片', async () => {
    const { assets, host } = fakeHost();
    const mgr = new AssetManager(host);
    await expect(mgr.add({ meta: meta('empty'), blob: new Blob([], { type: 'image/webp' }) })).rejects.toThrow(/空/);
    expect(assets).toEqual({});
    // 没有字节但有外链地址的仍然可以入库（纯链接素材）
    const linked = await mgr.add({ meta: meta('remote', { sourceUrl: 'https://cdn.test/r.webp' }), blob: null });
    expect(linked.asset.id).toBe('remote');
  });

  it('data: 内联数据不能当链接素材', async () => {
    const { assets, host } = fakeHost();
    const mgr = new AssetManager(host);
    await expect(mgr.addUrl('data:image/svg+xml;charset=utf-8,%3Csvg%3E')).rejects.toThrow(/内联/);
    expect(assets).toEqual({});
  });
});

describe('素材库与编辑器接线', () => {
  it('assets 面板已注册并渲染出上传入口', () => {
    const { app, host } = mount();
    app.setActivePanel('assets');
    const panel = host.querySelector<HTMLElement>('#wp-frag-list [data-panel="assets"]');
    expect(panel).not.toBeNull();
    expect(panel!.querySelector('#wp-asset-upload')).not.toBeNull();
    expect(app.Assets.length).toBe(0);
  });

  it('register 后面板出现缩略图，insert 在页面根插入带 assetId 的 img', () => {
    const { app, host } = mount();
    app.setActivePanel('assets');
    app.Assets.register(meta('a', { sourceUrl: 'https://cdn.test/a.webp' }));
    expect(host.querySelector('#wp-frag-list [data-asset="a"]')).not.toBeNull();
    expect(app.Assets.insert('a')).toBe(true);
    const root = app.currentProject().pages[0].root;
    const img = root.children?.find((node) => node.kind === 'element' && node.assetId === 'a');
    expect(img?.kind === 'element' ? img.tag : '').toBe('img');
  });

  it('被引用的素材删不掉，未被引用的可删', () => {
    const { app } = mount();
    app.Assets.register(meta('a'));
    app.Assets.register(meta('b'));
    const page = app.currentProject().pages[0];
    // 手动挂一个引用节点
    page.root.children = [
      ...(page.root.children ?? []),
      createElementNode('img', { assetId: 'a', attrs: {} })
    ];
    expect(app.Assets.remove('a')).toBe(false);
    expect(app.Assets.remove('b')).toBe(true);
  });
});
