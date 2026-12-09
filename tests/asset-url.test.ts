/**
 * 远端素材：链接解析、入库、去重，以及素材库「从链接添加」的表单行为。
 */
import { describe, expect, it, vi } from 'vitest';
import { describeImageUrl, importImageUrl, isRemoteImageUrl } from '../src/editor/assets/importAsset';
import { AssetManager, type AssetManagerHost } from '../src/editor/model/assets';
import { bindAssetUrlIntake } from '../src/editor/ui/assetIntake';
import type { AssetMeta } from '../src/editor/model/types';

function fakeHost(): { assets: Record<string, AssetMeta>; host: AssetManagerHost } {
  const assets: Record<string, AssetMeta> = {};
  const host: AssetManagerHost = {
    getAssets: () => assets,
    commit: (mutate) => mutate(assets),
    setBytes: vi.fn(),
    getBytes: () => null,
    dropBytes: vi.fn(),
    insertNode: () => true,
    usage: () => ({ count: 0, nodeIds: [] }),
    notify: vi.fn()
  };
  return { assets, host };
}

describe('链接解析', () => {
  it('只认 http(s)：把 javascript / file 挡在门外', () => {
    expect(isRemoteImageUrl('https://cdn.test/a.png')).toBe(true);
    expect(isRemoteImageUrl('http://cdn.test/a.png')).toBe(true);
    expect(isRemoteImageUrl('javascript:alert(1)')).toBe(false);
    expect(isRemoteImageUrl('file:///etc/passwd')).toBe(false);
    expect(isRemoteImageUrl('不是链接')).toBe(false);
  });

  it('从路径取文件名，query 参数不干扰，扩展名决定 mime', () => {
    expect(describeImageUrl('https://cdn.test/img/hero.webp?w=800&sig=x')).toMatchObject({
      fileName: 'hero.webp',
      mime: 'image/webp'
    });
    expect(describeImageUrl('https://cdn.test/a/b/logo.svg')).toMatchObject({
      fileName: 'logo.svg',
      mime: 'image/svg+xml'
    });
    // 没有扩展名时按位图兜底，不乱猜
    expect(describeImageUrl('https://cdn.test/img/12345').fileName).toBe('12345.webp');
  });

  it('importImageUrl 只记地址，不下载字节', async () => {
    const imported = await importImageUrl('https://cdn.test/hero.png', { probe: false });
    expect(imported.blob).toBeNull();
    expect(imported.meta.origin).toBe('url');
    expect(imported.meta.sourceUrl).toBe('https://cdn.test/hero.png');
    expect(imported.meta.bytes).toBe(0);
    expect(imported.meta.altStatus).toBe('pending');
    expect(imported.meta.fileName).toBe('hero.png');
  });

  it('非法链接直接抛错，不进素材库', async () => {
    await expect(importImageUrl('javascript:alert(1)')).rejects.toThrow('E-URL-INVALID');
  });
});

describe('AssetManager.addUrl', () => {
  it('同一个地址第二次添加直接复用，不产生新记录', async () => {
    const { assets, host } = fakeHost();
    const mgr = new AssetManager(host);
    const first = await mgr.addUrl('https://cdn.test/a.webp', { probe: false });
    const second = await mgr.addUrl('https://cdn.test/a.webp', { probe: false });
    expect(second.deduped).toBe(true);
    expect(second.asset.id).toBe(first.asset.id);
    expect(Object.keys(assets)).toHaveLength(1);
    expect(first.asset.origin).toBe('url');
  });

  it('空地址/非法地址不会被登记', async () => {
    const { assets, host } = fakeHost();
    const mgr = new AssetManager(host);
    await expect(mgr.addUrl('ftp://cdn.test/a.png')).rejects.toThrow();
    expect(Object.keys(assets)).toHaveLength(0);
  });
});

describe('素材库「从链接添加」表单', () => {
  function mount(): { root: HTMLElement; input: HTMLInputElement; button: HTMLElement } {
    const root = document.createElement('div');
    root.innerHTML = `<div id="wp-frag-list">
      <input id="wp-asset-url"><button id="wp-asset-url-add">加入</button>
      <span id="wp-asset-url-hint"></span>
    </div>`;
    document.body.append(root);
    return {
      root,
      input: root.querySelector<HTMLInputElement>('#wp-asset-url')!,
      button: root.querySelector<HTMLElement>('#wp-asset-url-add')!
    };
  }

  it('点「加入」把去掉首尾空格的链接交给宿主，成功后清空输入', async () => {
    const { root, input, button } = mount();
    const submit = vi.fn(async () => undefined);
    bindAssetUrlIntake({ root: () => root, t: (key) => key, submit });
    input.value = '  https://cdn.test/a.webp  ';
    button.click();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledWith('https://cdn.test/a.webp'));
    await vi.waitFor(() => expect(input.value).toBe(''));
  });

  it('回车也能提交；空输入不发请求', async () => {
    const { root, input } = mount();
    const submit = vi.fn(async () => undefined);
    bindAssetUrlIntake({ root: () => root, t: (key) => key, submit });

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(submit).not.toHaveBeenCalled();

    input.value = 'https://cdn.test/b.webp';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  });

  it('宿主抛错时把原因写回输入框，保留用户输入', async () => {
    const { root, input, button } = mount();
    bindAssetUrlIntake({
      root: () => root,
      t: (key) => key,
      submit: async () => {
        throw new Error('链接不是图片地址');
      }
    });
    input.value = 'https://cdn.test/x.txt';
    button.click();
    await vi.waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'));
    expect(root.querySelector('#wp-asset-url-hint')?.textContent).toBe('链接不是图片地址');
    expect(input.value).toBe('https://cdn.test/x.txt');
  });
});