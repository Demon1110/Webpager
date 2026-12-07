import { describe, expect, it } from 'vitest';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';
import { styleDeclsOf } from '../src/editor/render/inlineStyle';
import { buildOverrideCss, renderNode, type RenderContext } from '../src/editor/render/renderNode';
import { attrFieldsFor, isValidAttrName } from '../src/editor/style/attrsSchema';
import { CSS_FIELDS, isKnownCssProp, isValidCssValue } from '../src/editor/style/cssProps';

function ctxOf(project: Project): RenderContext {
  return { mode: 'export', nav: project.nav, assets: project.assets, overrides: new Map() };
}

describe('CSS 属性写入覆盖类', () => {
  it('inlineStyle 并入 .wp-n-<id> 覆盖类，且元素不带 style 属性', () => {
    const project = createEmptyProject();
    const node = createElementNode('div', {
      inlineStyle: { display: 'grid', 'grid-template-columns': 'repeat(3, 1fr)' },
      children: [createTextNode('x')]
    });
    const ctx = ctxOf(project);
    const html = renderNode(node, ctx);
    expect(html).not.toContain('style=');
    expect(html).toContain(`wp-n-${node.id}`);
    expect(ctx.overrides.get(node.id)).toEqual(['display: grid;', 'grid-template-columns: repeat(3, 1fr);']);
    expect(buildOverrideCss(ctx.overrides)).toContain(`.wp-page .wp-n-${node.id} { display: grid;`);
  });

  it('意图声明在前，inlineStyle 同名属性在后（覆盖意图）', () => {
    const project = createEmptyProject();
    const node = createElementNode('div', {
      intent: { paddingY: 'lg' },
      inlineStyle: { 'padding-top': '3px' }
    });
    const ctx = ctxOf(project);
    renderNode(node, ctx);
    const decls = ctx.overrides.get(node.id)!;
    expect(decls.indexOf('padding-top: 3px;')).toBeGreaterThan(decls.indexOf('padding-top: 24px;'));
  });

  it('子级不设字号时只输出父级声明，继承交给 CSS', () => {
    const project = createEmptyProject();
    const child = createElementNode('p', { inlineStyle: { color: '#0f172a' } });
    const parent = createElementNode('section', { inlineStyle: { 'font-size': '18px' }, children: [child] });
    const ctx = ctxOf(project);
    renderNode(parent, ctx);
    expect(ctx.overrides.get(parent.id)).toEqual(['font-size: 18px;']);
    expect(ctx.overrides.get(child.id)).toEqual(['color: #0f172a;']);
  });

  it('图片节点也能带覆盖类与编辑期 id', () => {
    const project = createEmptyProject();
    const img = createElementNode('img', { attrs: { src: '', alt: '' }, inlineStyle: { 'border-radius': '12px' } });
    const ctx = ctxOf(project);
    const html = renderNode(img, { ...ctx, mode: 'editor' });
    expect(html.startsWith('<img')).toBe(true);
    expect(html).toContain('data-wp-id=');
    expect(html).toContain(`wp-n-${img.id}`);
    expect(ctx.overrides.get(img.id)).toEqual(['border-radius: 12px;']);
  });
});

describe('styleDeclsOf 清洗', () => {
  it('拒绝注入字符与非法属性名', () => {
    const decls = styleDeclsOf({
      color: '#fff',
      'bad prop': '1px',
      width: '10px; } body { display:none',
      'background-image': 'url(javascript:alert(1))',
      height: ''
    });
    expect(decls).toEqual(['color: #fff;']);
  });

  it('保留自定义属性（CSS 变量）', () => {
    expect(styleDeclsOf({ '--brand': '#0d9488' })).toEqual(['--brand: #0d9488;']);
  });
});

describe('属性 schema', () => {
  it('CSS 字段去重且属性名合法', () => {
    const props = CSS_FIELDS.map((field) => field.prop);
    expect(new Set(props).size).toBe(props.length);
    for (const prop of props) expect(isKnownCssProp(prop), prop).toBe(true);
  });

  it('拒绝 javascript: 值，接受 CSS 变量与原生值', () => {
    expect(isValidCssValue('color', '#fff')).toBe(true);
    expect(isValidCssValue('font-size', '1.25rem')).toBe(true);
    expect(isValidCssValue('color', 'javascript:alert(1)')).toBe(false);
    expect(isValidCssValue('--brand', '#0d9488')).toBe(true);
    expect(isKnownCssProp('nonsense-prop')).toBe(false);
  });

  it('标签属性按标签给出，属性名过滤事件与 style/class', () => {
    const fields = attrFieldsFor('a').map((field) => field.key);
    expect(fields).toEqual(expect.arrayContaining(['href', 'target', 'title']));
    expect(attrFieldsFor('img').map((field) => field.key)).toContain('alt');
    expect(isValidAttrName('aria-label')).toBe(true);
    expect(isValidAttrName('data-id')).toBe(true);
    expect(isValidAttrName('onclick')).toBe(false);
    expect(isValidAttrName('style')).toBe(false);
    expect(isValidAttrName('1bad')).toBe(false);
  });
});
