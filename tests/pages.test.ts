/**
 * Pages API 烟测：增删改查、选中、复制、路径校验、事件与撤销。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import type { ElementNode } from '../src/editor/model/types';

const apps: EditorApp[] = [];

function mount() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('页面 API 烟测'), {});
  apps.push(app);
  return app;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
  }
});

describe('Pages API', () => {
  it('新增页面：自动标题 / 路径，并自动选中', () => {
    const app = mount();
    const added = vi.fn();
    app.on('editor:page-added', added);
    const page = app.Pages.add();
    expect(page).not.toBeNull();
    expect(page!.title).toBe('页面 2');
    expect(page!.path).toBe('/page-2.html');
    expect(page!.isSelected).toBe(true);
    expect(app.Pages.length).toBe(2);
    expect(added).toHaveBeenCalledTimes(1);
    expect(app.currentProject().pages.at(-1)!.id).toBe(page!.id);
  });

  it('自定义标题 / 路径：路径补前导斜杠，非法路径被拒', () => {
    const app = mount();
    const ok = app.Pages.add({ title: '关于我们', path: 'about.html' });
    expect(ok!.path).toBe('/about.html');
    expect(ok!.title).toBe('关于我们');
    expect(app.Pages.add({ title: '坏路径', path: 'http://x.com/a b' })).toBeNull();
  });

  it('复制页面：标题加“副本”，路径不冲突，插在原页之后', () => {
    const app = mount();
    const source = app.Pages.add({ title: '产品', path: '/product.html' })!;
    const copy = app.Pages.duplicate(source.id)!;
    expect(copy.title).toBe('产品 副本');
    expect(copy.path).toBe('/product-copy.html');
    const index = app.Pages.toArray().findIndex((page) => page.id === copy.id);
    const sourceIndex = app.Pages.toArray().findIndex((page) => page.id === source.id);
    expect(index).toBe(sourceIndex + 1);
    expect(copy.isSelected).toBe(true);
    expect(copy.root.id).not.toBe(source.root.id);
  });

  it('改名改路径：重名路径被拒，成功时广播 page-updated', () => {
    const app = mount();
    const page = app.Pages.add({ title: 'A', path: '/a.html' })!;
    const updated = vi.fn();
    app.on('editor:page-updated', updated);
    expect(page.set({ title: 'B', path: '/b.html' })).toBe(true);
    expect(page.title).toBe('B');
    expect(page.path).toBe('/b.html');
    expect(updated).toHaveBeenCalledTimes(1);
    // 与首页 "/" 冲突
    expect(page.set({ path: '/' })).toBe(false);
    expect(page.path).toBe('/b.html');
  });

  it('删除：最后一页不可删；删当前页后选中自动回落', () => {
    const app = mount();
    const removedEvent = vi.fn();
    app.on('editor:page-removed', removedEvent);
    expect(app.Pages.remove(app.Pages.getMain()!.id)).toBe(false);
    const second = app.Pages.add({ title: '第二页' })!;
    expect(app.Pages.remove(second.id)).toBe(true);
    expect(app.Pages.length).toBe(1);
    expect(app.Pages.getSelected()!.id).toBe(app.Pages.getMain()!.id);
    expect(removedEvent).toHaveBeenCalledTimes(1);
  });

  it('查询：get / has / getAll / getMain / getSelected / get 字段', () => {
    const app = mount();
    const page = app.Pages.add({ title: '查询页', path: '/q.html' })!;
    expect(app.Pages.has(page.id)).toBe(true);
    expect(app.Pages.get(page.id)!.get('title')).toBe('查询页');
    expect(app.Pages.get(page.id)!.get('path')).toBe('/q.html');
    expect(app.Pages.get('nope')).toBeNull();
    expect(app.Pages.getAll()).toHaveLength(2);
    expect(app.Pages.getMain()!.path).toBe('/');
    expect(app.Pages.getSelected()!.id).toBe(page.id);
    expect(page.toJSON().id).toBe(page.id);
  });

  it('切换页面：清空选中节点并广播 page-selected', () => {
    const app = mount();
    const main = app.Pages.getMain()!;
    const second = app.Pages.add()!;
    const selected = vi.fn();
    app.on('editor:page-selected', selected);
    expect(app.Pages.select(main.id)).toBe(true);
    expect(selected).toHaveBeenCalledTimes(1);
    expect((selected.mock.calls[0][0] as { previous: string }).previous).toBe(second.id);
    expect(app.Pages.getSelected()!.id).toBe(main.id);
  });

  it('新增页面可撤销', () => {
    const app = mount();
    const page = app.Pages.add({ title: '临时页' })!;
    expect(app.Pages.length).toBe(2);
    (app as unknown as { undo(): void }).undo();
    expect(app.Pages.length).toBe(1);
    expect(app.Pages.has(page.id)).toBe(false);
    expect(app.Pages.getSelected()).not.toBeNull();
  });
});

describe('页面节点的结构约定', () => {
  it('新页面根节点是单页根，带 wp-page 类且无子节点', () => {
    const app = mount();
    const page = app.Pages.add()!;
    const root = page.root as ElementNode;
    expect(root.tag).toBe('div');
    expect(root.classList).toContain('wp-page');
    expect(root.children ?? []).toHaveLength(0);
  });
});
