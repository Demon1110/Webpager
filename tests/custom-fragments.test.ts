import { beforeEach, describe, expect, it } from 'vitest';
import { createFragmentFromHtml, fragmentFromRecord } from '../src/editor/fragments/createFromHtml';
import { addCustomFragment, loadCustomFragments, removeCustomFragment } from '../src/editor/fragments/customStore';
import { getFragment, setCustomFragments } from '../src/editor/fragments/registry';

const sample = `<section class="bg-teal-50 px-6 py-20"><h2 class="text-3xl font-bold text-teal-900">{{param.title}}</h2></section>`;

describe('createFragmentFromHtml', () => {
  it('接受单一根元素并生成可渲染片段', () => {
    const result = createFragmentFromHtml({ name: '定价区', group: 'content', html: sample });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fragment.id).toMatch(/^custom-[a-z0-9]{6}$/);
    expect(result.fragment.scopeClass).toMatch(/^wp-f-custom-[a-z0-9]{6}-[0-9a-f]{8}$/);
    expect(result.fragment.templateHtml).toContain('bg-teal-50');
  });

  it('提取 {{param.x}} 为文本参数', () => {
    const result = createFragmentFromHtml({ name: '标题区', html: sample });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fragment.params.map((param) => param.key)).toEqual(['title']);
    expect(result.fragment.params[0].type).toBe('text');
  });

  it('多根元素拒绝并给出 F-MULTIROOT', () => {
    const result = createFragmentFromHtml({ name: '两段', html: '<div>a</div><div>b</div>' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('F-MULTIROOT');
  });

  it('空名称与空内容拒绝', () => {
    expect(createFragmentFromHtml({ name: '  ', html: sample }).ok).toBe(false);
    expect(createFragmentFromHtml({ name: '空', html: '   ' }).ok).toBe(false);
  });

  it('剥离脚本并统计', () => {
    const result = createFragmentFromHtml({
      name: '带脚本',
      html: '<div><script>alert(1)</script><p>hi</p></div>'
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sanitize.removedScripts).toBeGreaterThan(0);
    expect(result.fragment.templateHtml).not.toContain('<script');
  });

  it('同一内容 hash 稳定', () => {
    const a = createFragmentFromHtml({ name: 'A', html: sample });
    const b = createFragmentFromHtml({ name: 'B', html: sample });
    if (!a.ok || !b.ok) throw new Error('expected ok');
    expect(a.fragment.scopeClass.split('-').at(-1)).toBe(b.fragment.scopeClass.split('-').at(-1));
    expect(a.fragment.id).not.toBe(b.fragment.id);
  });
});

describe('自建片段存储与注册表', () => {
  beforeEach(() => {
    localStorage.clear();
    setCustomFragments([]);
  });

  it('localStorage 往返', () => {
    const created = createFragmentFromHtml({ name: '卡片', html: '<div class="p-4">x</div>' });
    if (!created.ok) throw new Error('expected ok');
    addCustomFragment(created.record);
    const loaded = loadCustomFragments();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(created.record.id);
    expect(fragmentFromRecord(loaded[0]).templateHtml).toContain('p-4');
  });

  it('注册后可被 getFragment 找到', () => {
    const created = createFragmentFromHtml({ name: '卡片', html: '<div class="p-4">x</div>' });
    if (!created.ok) throw new Error('expected ok');
    setCustomFragments(addCustomFragment(created.record));
    expect(getFragment(created.fragment.id)?.name).toBe('卡片');
  });

  it('删除按 id 生效', () => {
    const created = createFragmentFromHtml({ name: '卡片', html: '<div class="p-4">x</div>' });
    if (!created.ok) throw new Error('expected ok');
    addCustomFragment(created.record);
    removeCustomFragment(created.record.id);
    expect(loadCustomFragments()).toHaveLength(0);
  });

  it('损坏数据兜底为空表', () => {
    localStorage.setItem('webpager.fragments.v1', '{not json');
    expect(loadCustomFragments()).toEqual([]);
  });
});
