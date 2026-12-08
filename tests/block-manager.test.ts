import { describe, expect, it, vi } from 'vitest';
import { blockManager, BlockManager, libraryItemsByCategory, registerLibraryItem } from '../src/editor/fragments/library';

const frag = (id: string, group = 'content') => ({
  id,
  name: id,
  group,
  scopeClass: 'wp-f-x',
  version: '1.0.0',
  params: [],
  slots: [],
  templateHtml: '<div>x</div>',
  styleCss: ''
});

describe('片段库分类（BlockManager）', () => {
  it('种子分类齐备，带默认展开状态', () => {
    const mgr = new BlockManager();
    const ids = mgr.getCategories().map((c) => c.id);
    expect(ids).toEqual(['basic', 'content', 'nav', 'custom', 'plugin']);
    expect(mgr.getCategory('basic')?.open).toBe(true);
    expect(mgr.getCategory('nav')?.open).toBe(false);
  });

  it('可新增自定义分类，内置分类不可删除', () => {
    const mgr = new BlockManager();
    const added = mgr.addCategory({ id: 'mine', label: '我的分类' });
    expect(added.open).toBe(true);
    expect(mgr.getCategories().map((c) => c.id)).toContain('mine');
    expect(mgr.removeCategory('basic')).toBe(false);
    expect(mgr.getCategory('basic')).not.toBeNull();
    expect(mgr.removeCategory('mine')).toBe(true);
    expect(mgr.getCategory('mine')).toBeNull();
  });

  it('展开状态可切换并通知监听者，silent 不通知', () => {
    const mgr = new BlockManager();
    const listener = vi.fn();
    const off = mgr.onChange(listener);
    mgr.setCategoryOpen('content', false);
    expect(mgr.getCategory('content')?.open).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    mgr.setCategoryOpen('content', true, { silent: true });
    expect(mgr.getCategory('content')?.open).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    mgr.setCategoryOpen('content', false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('插件条目可指定分类，未建分类时自动创建；可在分类内查询', () => {
    const dispose = registerLibraryItem({
      id: 'plug-a',
      label: '插件A',
      category: { id: 'plug-cat', label: '插件分类', open: false },
      fragment: frag('plug-a')
    });
    expect(blockManager.getCategory('plug-cat')?.label).toBe('插件分类');
    expect(blockManager.getCategory('plug-cat')?.open).toBe(false);
    expect(libraryItemsByCategory('plug-cat').map((i) => i.id)).toEqual(['plug-a']);
    dispose();
    expect(libraryItemsByCategory('plug-cat')).toHaveLength(0);
  });

  it('未给分类的插件条目落在内置 plugin 分类；内置片段按 group 分流', () => {
    const dispose = registerLibraryItem({ id: 'plug-b', label: '插件B', fragment: frag('plug-b') });
    expect(libraryItemsByCategory('plugin').some((i) => i.id === 'plug-b')).toBe(true);
    expect(libraryItemsByCategory('nav').some((i) => i.id === 'site-header')).toBe(true);
    expect(libraryItemsByCategory('content').some((i) => i.id === 'hero-banner')).toBe(true);
    expect(libraryItemsByCategory('basic').length).toBeGreaterThan(0);
    dispose();
  });
});
