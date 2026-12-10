/**
 * 图片更换：只有 `<img>` 节点才有入口；素材点击选中图片时直接替换而不是嵌套插入。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import type { AssetMeta } from '../src/editor/model/types';

const apps: EditorApp[] = [];

if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = vi.fn(() => 'blob:test') as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL;
}

function meta(id: string): AssetMeta {
  return {
    id,
    fileName: `${id}.webp`,
    mime: 'image/webp',
    width: 640,
    height: 480,
    bytes: 2048,
    origin: 'local',
    alt: id,
    altStatus: 'confirmed'
  };
}

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('图片更换'), {});
  apps.push(app);
  return { app, host };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 已销毁
    }
  }
  document.body.innerHTML = '';
});

describe('图片元素专用操作', () => {
  it('普通节点不再出现「插入图片」，图片节点才有「更换图片」菜单项', () => {
    const { app } = mount();
    (app as unknown as { floatBarView(): { ensure(): HTMLElement } }).floatBarView().ensure();
    const box = app.Nodes.add('div');
    expect(box).not.toBeNull();
    app.Selection.set(box!.id);
    document.querySelector<HTMLElement>('[data-float-action="more"]')!.click();
    const menus = [...document.querySelectorAll<HTMLElement>('.wp-float-menu [data-menu-action]')];
    expect(menus.length).toBeGreaterThan(0);
    expect(document.querySelector('[data-menu-action="image"]')).toBeNull();
    expect(document.querySelector('[data-menu-action="replace-image"]')).toBeNull();
    // 再点一次「更多」收起菜单，避免旧菜单内容串到下一次选中
    document.querySelector<HTMLElement>('[data-float-action="more"]')?.click();

    const img = app.Nodes.add('img');
    expect(img).not.toBeNull();
    app.Selection.set(img!.id);
    document.querySelector<HTMLElement>('[data-float-action="more"]')!.click();
    expect(document.querySelector('[data-menu-action="image"]')).toBeNull();
    expect(document.querySelector('[data-menu-action="replace-image"]')).not.toBeNull();
  });

  it('选中图片节点时点素材是替换：节点数不变，assetId 指向新素材', () => {
    const { app } = mount();
    app.Assets.register(meta('a'));
    app.Assets.insert('a');
    const root = app.currentProject().pages[0].root;
    const image = root.children!.find((child) => child.kind === 'element' && child.tag === 'img');
    expect(image).toBeTruthy();
    expect(image!.kind === 'element' ? image!.assetId : null).toBe('a');

    app.Assets.register(meta('b'));
    expect(app.Assets.insert('b')).toBe(true);
    const after = app.currentProject().pages[0].root.children!;
    expect(after.filter((child) => child.kind === 'element' && child.tag === 'img')).toHaveLength(1);
    const replaced = after.find((child) => child.id === image!.id);
    expect(replaced?.kind === 'element' ? replaced!.assetId : null).toBe('b');
    expect(app.Nodes.get(image!.id)).not.toBeNull();
  });

  it('图片节点检视器有更换按钮，普通节点没有', () => {
    const { app, host } = mount();
    const img = app.Nodes.add('img');
    app.Selection.set(img!.id);
    expect(host.querySelector('[data-action="replace-image"]')).not.toBeNull();
    const box = app.Nodes.add('section');
    app.Selection.set(box!.id);
    expect(host.querySelector('[data-action="replace-image"]')).toBeNull();
    expect(host.querySelector('[data-action="image"]')).toBeNull();
  });
});
