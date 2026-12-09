/**
 * 检查器「图片」段：素材 / 手填链接两种来源的切换，以及 alt 的落位。
 *
 * 这里是「img 到底在用哪张图」的唯一入口，所以测三件事：
 * 1. 素材模式的节点显示素材地址，改链接就切到手填模式（`assetId` 被清掉）；
 * 2. 手填模式的节点改 alt 写 `attrs.alt`，标装饰性补 `role="presentation"`；
 * 3. 同一份字节重复入库只留一条（去重发生在 `Assets.add`）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createElementNode, createEmptyProject } from '../src/editor/model/project';
import type { AssetMeta, ElementNode } from '../src/editor/model/types';

const apps: EditorApp[] = [];

if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = vi.fn(() => 'blob:test') as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
}

function assetMeta(id: string, patch: Partial<AssetMeta> = {}): AssetMeta {
  return {
    id,
    fileName: `${id}.webp`,
    mime: 'image/webp',
    width: 1200,
    height: 800,
    bytes: 4096,
    origin: 'local',
    alt: `${id} 的描述`,
    altStatus: 'confirmed',
    ...patch
  };
}

/** 挂一个编辑器，页面根下放一张图并选中它 */
function mount(node: ElementNode): { app: EditorApp; host: HTMLElement } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  // 测试里不落盘：字节留内存，避免各用例共用一个 IndexedDB
  const app = new EditorApp(host, createEmptyProject('图片源烟测'), { assets: { persist: false } });
  apps.push(app);
  const page = app.currentProject().pages[0];
  page.root.children = [node];
  app.Selection.set(node.id);
  return { app, host };
}

function inspectorInput(host: HTMLElement, selector: string): HTMLInputElement {
  const el = host.querySelector<HTMLInputElement>(`.wp-inspector ${selector}`);
  if (!el) throw new Error(`missing ${selector}`);
  return el;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 忽略
    }
  }
  document.body.innerHTML = '';
});

describe('图片源：素材', () => {
  it('显示素材地址与 alt 状态；改链接后清掉 assetId 并落 attrs.src', () => {
    const img = createElementNode('img', { assetId: 'a', attrs: { src: '', alt: '' }, children: [] });
    const { app, host } = mount(img);
    app.Assets.register(assetMeta('a', { sourceUrl: 'https://cdn.test/a.webp' }));
    app.Selection.set(img.id);

    const srcInput = inspectorInput(host, '#wp-img-src');
    expect(srcInput.value).toBe('https://cdn.test/a.webp');
    expect(host.querySelector('.wp-inspector')?.textContent).toContain('素材：a.webp');

    srcInput.value = 'https://other.test/b.avif';
    srcInput.dispatchEvent(new Event('change'));

    const node = app.currentProject().pages[0].root.children![0] as ElementNode;
    expect(node.assetId).toBeUndefined();
    expect(node.attrs['src']).toBe('https://other.test/b.avif');
    // alt 从素材继承过来，不会因为换源丢掉无障碍信息
    expect(node.attrs['alt']).toBe('a 的描述');
  });
});

describe('图片源：手填链接', () => {
  it('alt 写进 attrs.alt，标装饰性补 role=presentation', () => {
    const img = createElementNode('img', { attrs: { src: 'https://cdn.test/x.png', alt: '' }, children: [] });
    const { app, host } = mount(img);

    const altInput = inspectorInput(host, '#wp-alt');
    altInput.value = '一张示例图';
    altInput.dispatchEvent(new Event('change'));
    let node = app.currentProject().pages[0].root.children![0] as ElementNode;
    expect(node.attrs['alt']).toBe('一张示例图');

    host.querySelector<HTMLElement>('.wp-inspector #wp-alt-deco')!.click();
    node = app.currentProject().pages[0].root.children![0] as ElementNode;
    expect(node.attrs['alt']).toBe('');
    expect(node.attrs['role']).toBe('presentation');
  });

  it('没有图片的 img 也会给出提示，而不是整段消失', () => {
    const img = createElementNode('img', { attrs: {}, children: [] });
    const { host } = mount(img);
    expect(host.querySelector('.wp-inspector')?.textContent).toContain('还没有图片');
    expect(host.querySelector('.wp-inspector #wp-img-src')).not.toBeNull();
  });
});

describe('素材入库去重（经编辑器）', () => {
  it('同一份字节上传两次只留一条素材', async () => {
    const { app } = mount(createElementNode('div', { children: [] }));
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const imported = () => ({
      meta: assetMeta(`id-${Math.random().toString(36).slice(2, 7)}`),
      blob: new Blob([bytes], { type: 'image/webp' })
    });

    const first = await app.Assets.add(imported());
    const second = await app.Assets.add(imported());
    expect(first.deduped).toBe(false);
    expect(second.deduped).toBe(true);
    expect(second.asset.id).toBe(first.asset.id);
    expect(app.Assets.list()).toHaveLength(1);
  });
});