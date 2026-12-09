import { describe, expect, it } from 'vitest';
import { exportProject } from '../src/editor/export/exportProject';
import { BUILTIN_FRAGMENTS, getFragment } from '../src/editor/fragments/registry';
import { createElementNode, createEmptyProject, createPageNode, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';
import { injectNav } from '../src/editor/render/nav';
import { renderDocument, renderNode, type RenderContext } from '../src/editor/render/renderNode';
import { validate } from '../src/editor/validate/validators';

const known = new Set(BUILTIN_FRAGMENTS.map((fragment) => fragment.id));

const ctx = (nav: Project['nav'] = []): RenderContext => ({
  mode: 'export',
  nav,
  assets: {},
  overrides: new Map()
});

describe('导航装配', () => {
  it('inline 变体按 nav 生成链接，分组项输出 aria-disabled', () => {
    const html = injectNav('<nav data-wp-nav="inline"></nav>', [
      { id: 'v_1', label: '首页', href: '/', children: [] },
      { id: 'v_2', label: '产品', href: '', children: [{ id: 'v_3', label: 'A', href: '/a.html', children: [] }] }
    ]);
    expect(html).toContain('>首页</a>');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('>A</a>');
  });

  it('drawer / stack 变体同样注入', () => {
    const nav = [{ id: 'v_1', label: '首页', href: '/', children: [] }];
    expect(injectNav('<div data-wp-nav="drawer"></div>', nav)).toContain('px-6 py-3');
    expect(injectNav('<nav data-wp-nav="stack"></nav>', nav)).toContain('block py-1');
  });

  it('header 片段渲染时读取 nav，而不是模板里写死', () => {
    const fragment = getFragment('site-header')!;
    const html = renderNode(
      createElementNode('div', { fragment: { id: 'site-header' }, props: { title: '站点' }, slots: {}, children: [] }),
      ctx([
        { id: 'v_1', label: '首页', href: '/', children: [] },
        { id: 'v_2', label: '关于我们', href: '/about.html', children: [] }
      ])
    );
    expect(html).toContain('关于我们');
    expect(html).not.toContain('data-wp-nav');
    expect(fragment.templateHtml).toContain('data-wp-nav');
  });
});

describe('校验器新增编码', () => {
  function htmlOf(project: Project): Map<string, string> {
    const map = new Map<string, string>();
    for (const page of project.pages) map.set(page.id, renderDocument(page, ctx(project.nav)));
    return map;
  }

  function run(project: Project, extra: Partial<Parameters<typeof validate>[0]> = {}) {
    return validate({
      project,
      htmlByPage: htmlOf(project),
      cssBytes: 1024,
      knownFragmentIds: known,
      ...extra
    });
  }

  function projectWith(fragmentId: string, props: Record<string, unknown>, slots: Record<string, never[]> = {}) {
    const project = createEmptyProject();
    project.pages[0].root.children = [
      createElementNode('div', { fragment: { id: fragmentId }, props: props as never, slots, children: [] })
    ];
    return project;
  }

  it('E-FRAG-PARAM：必填参数缺值', () => {
    const project = projectWith('hero-banner', {});
    expect(run(project).some((item) => item.code === 'E-FRAG-PARAM')).toBe(true);
  });

  it('W-FRAG-PARAM：文本超 maxLength', () => {
    const project = projectWith('hero-banner', { title: 'x'.repeat(60), body: { html: '正文' } });
    const records = run(project);
    expect(records.some((item) => item.code === 'W-FRAG-PARAM')).toBe(true);
    expect(records.some((item) => item.severity === 'Blocker' && item.code === 'E-FRAG-PARAM')).toBe(false);
  });

  it('W-SLOT-EMPTY：必填插槽为空', () => {
    const project = projectWith('carousel', { autoplay: true }, { slides: [] });
    expect(run(project).some((item) => item.code === 'W-SLOT-EMPTY')).toBe(true);
  });

  it('E-PARSE：节点处于 parseError', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [createElementNode('div', { parseStatus: 'parseError', children: [] })];
    expect(run(project).some((item) => item.code === 'E-PARSE')).toBe(true);
  });

  it('W-TW-UNDEFINED：调色板外颜色类', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [createElementNode('div', { classList: ['bg-brand-500', 'p-4'], children: [] })];
    const records = run(project);
    expect(records.some((item) => item.code === 'W-TW-UNDEFINED')).toBe(true);
  });

  it('E-SNAPSHOT：类名存在但快照为空', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [createElementNode('div', { classList: ['p-4'], children: [] })];
    expect(run(project, { utilitiesCss: '' }).some((item) => item.code === 'E-SNAPSHOT')).toBe(true);
    expect(run(project, { utilitiesCss: '.p-4{padding:16px}' }).some((item) => item.code === 'E-SNAPSHOT')).toBe(false);
  });

  it('E-GEOMETRY：存在 >4px 偏差，消息带条数与最差值', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [createElementNode('div', { children: [createTextNode('x')] })];
    const records = run(project, { geometryDrift: [{ nodeId: 'n_1', viewport: 375, deltaPx: 9 }] });
    const record = records.find((item) => item.code === 'E-GEOMETRY');
    expect(record?.severity).toBe('Blocker');
    expect(record?.message).toContain('1 处');
    expect(record?.message).toContain('9.0px');
    expect(record?.message).toContain('@375');
  });

  it('E-ALT：素材库里有待确认的图，但没插进任何页面时不拦导出', () => {
    const project = createEmptyProject();
    project.assets['a_1'] = {
      id: 'a_1',
      fileName: '备用图.webp',
      mime: 'image/webp',
      width: 800,
      height: 600,
      bytes: 1024,
      origin: 'local',
      alt: '备用图',
      altStatus: 'pending'
    };
    project.pages[0].root.children = [createElementNode('div', { children: [createTextNode('x')] })];
    expect(run(project).some((item) => item.code === 'E-ALT')).toBe(false);
  });

  it('E-ALT：图被插进页面才拦，并报出文件名', () => {
    const project = createEmptyProject();
    project.assets['a_1'] = {
      id: 'a_1',
      fileName: '产品 图.webp',
      mime: 'image/webp',
      width: 800,
      height: 600,
      bytes: 1024,
      origin: 'local',
      alt: '产品 图',
      altStatus: 'pending'
    };
    project.pages[0].root.children = [createElementNode('img', { assetId: 'a_1', children: [] })];
    const record = run(project).find((item) => item.code === 'E-ALT');
    expect(record?.severity).toBe('Blocker');
    expect(record?.message).toContain('产品 图.webp');
    expect(record?.detail?.asset).toBe('a_1');
  });

  it('E-NAV-LINK：锚点未命中目标页 id', () => {
    const project = createEmptyProject();
    project.nav = [{ id: 'v_1', label: '首页', href: '/#nope', children: [] }];
    expect(run(project).some((item) => item.code === 'E-NAV-LINK')).toBe(true);
  });

  it('W-TW-UNDEFINED：同一个未定义颜色类只报一次', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [
      createElementNode('div', { classList: ['bg-teal'] }),
      createElementNode('div', { classList: ['bg-teal'] }),
      createElementNode('div', { classList: ['text-teal'] })
    ];
    const codes = run(project).filter((item) => item.code === 'W-TW-UNDEFINED');
    expect(codes).toHaveLength(2);
  });
});

describe('多页导出', () => {
  it('首页落 index.html，其余按 path 平铺', () => {
    const project = createEmptyProject();
    project.pages.push({
      id: 'p_about',
      title: '关于',
      path: '/about.html',
      meta: {},
      root: createPageNode([createTextNode('关于')])
    });
    project.nav.push({ id: 'v_2', label: '关于', href: '/about.html', children: [] });

    const exported = exportProject(project, known, { utilitiesCss: '.p-4{padding:16px}' });
    const paths = exported.files.map((file) => file.path);
    expect(paths).toContain('index.html');
    expect(paths).toContain('about.html');
    expect(exported.blocked).toBe(false);
  });
});
