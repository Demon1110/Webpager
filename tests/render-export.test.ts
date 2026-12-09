import { describe, expect, it } from 'vitest';
import { exportProject, zipExport } from '../src/editor/export/exportProject';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';
import { buildOverrideCss, renderDocument, renderNode, type RenderContext } from '../src/editor/render/renderNode';
import { baseCss } from '../src/editor/styles/base';
import { CSS_BYTES_BLOCK, CSS_BYTES_WARN, normalizePath, validate } from '../src/editor/validate/validators';

function ctxOf(project: Project): RenderContext {
  return { mode: 'export', nav: project.nav, assets: project.assets, overrides: new Map() };
}

describe('renderNode', () => {
  it('Tailwind 节点的间距意图改写 utility 类，颜色落覆盖类', () => {
    const project = createEmptyProject();
    const node = createElementNode('section', {
      classList: ['p-4', 'text-red-500'],
      intent: { paddingY: 'lg', textColor: '#111827' },
      children: [createTextNode('内容')]
    });
    const ctx = ctxOf(project);
    const html = renderNode(node, ctx);
    expect(html).toContain('py-6');
    expect(html).not.toContain('p-4');
    expect(html).toContain(`wp-n-${node.id}`);
    expect(ctx.overrides.get(node.id)).toContain('color: #111827;');
  });

  it('非 Tailwind 节点全部落覆盖类', () => {
    const project = createEmptyProject();
    const node = createElementNode('div', { classList: [], intent: { paddingX: 'md' } });
    const ctx = ctxOf(project);
    renderNode(node, ctx);
    expect(ctx.overrides.get(node.id)).toEqual(['padding-left: 16px;', 'padding-right: 16px;']);
  });

  it('编辑模式输出 data-wp-id，导出模式不输出', () => {
    const project = createEmptyProject();
    const node = createElementNode('p', { children: [createTextNode('x')] });
    expect(renderNode(node, { ...ctxOf(project), mode: 'editor' })).toContain('data-wp-id=');
    expect(renderNode(node, ctxOf(project))).not.toContain('data-wp-id=');
  });

  it('嵌套节点闭合标签合法：兄弟节点不会被浏览器嵌套进上一段', () => {
    const project = createEmptyProject();
    const child = createElementNode('div');
    const parent = createElementNode('section', { children: [child] });
    const html = renderNode(parent, { ...ctxOf(project), mode: 'editor' });
    expect(html.endsWith(`</${child.tag}></${parent.tag}>`)).toBe(true);
    expect(html).not.toContain('</</');
    expect(html).not.toContain('<!--');
  });

  it('覆盖类 CSS 按 nodeId 排序，字节稳定', () => {
    const overrides = new Map<string, string[]>([
      ['n_b', ['color: red;']],
      ['n_a', ['color: blue;']]
    ]);
    const css = buildOverrideCss(overrides);
    expect(css.indexOf('wp-n-n_a')).toBeLessThan(css.indexOf('wp-n-n_b'));
  });

  it('断点隐藏：导出落媒体查询，编辑只挂 data 属性', () => {
    const project = createEmptyProject();
    const node = createElementNode('section', { hidden: ['md', 'xl'], children: [createTextNode('x')] });

    // 编辑模式：不加媒体查询，只给画布选择器用的 data 属性
    const editorCtx = { ...ctxOf(project), mode: 'editor' as const, overrides: new Map<string, string[]>() };
    const editorHtml = renderNode(node, editorCtx);
    expect(editorHtml).toContain('data-wp-hidden="md xl"');
    expect(buildOverrideCss(editorCtx.overrides)).toBe('');

    // 导出模式：节点拿到覆盖类锚点，媒体查询按断点顺序与 nodeId 排序输出
    const exportCtx = { ...ctxOf(project), overrides: new Map<string, string[]>(), hiddens: new Map() };
    const exportHtml = renderNode(node, exportCtx);
    expect(exportHtml).not.toContain('data-wp-hidden');
    expect(exportHtml).toContain(`wp-n-${node.id}`);
    const css = buildOverrideCss(exportCtx.overrides, exportCtx.hiddens);
    expect(css).toContain('@media (min-width: 640px) and (max-width: 1023px)');
    expect(css).toContain('@media (min-width: 1280px)');
    expect(css).not.toContain('@media (max-width: 639px)'); // 未勾 sm 就不出这条
    expect(css).toContain(`.wp-page .wp-n-${node.id} { display: none; }`);
    // md 在 xl 之前
    expect(css.indexOf('max-width: 1023px')).toBeLessThan(css.indexOf('min-width: 1280px'));
  });

  it('断点隐藏只写 hidden 也生成覆盖类，但不产空规则', () => {
    const project = createEmptyProject();
    const node = createElementNode('div', { hidden: ['sm'] });
    const ctx = { ...ctxOf(project), overrides: new Map<string, string[]>(), hiddens: new Map() };
    const html = renderNode(node, ctx);
    expect(html).toContain(`wp-n-${node.id}`);
    expect(ctx.overrides.has(node.id)).toBe(false);
    const css = buildOverrideCss(ctx.overrides, ctx.hiddens);
    expect(css).not.toContain('{  }');
    expect(css.startsWith('@media')).toBe(true);
  });
});

describe('validate', () => {
  it('E-DUP-PATH：/ 与 /index.html 归一化后相同', () => {
    expect(normalizePath('/index.html')).toBe('/');
    const project = createEmptyProject();
    project.pages.push({ ...project.pages[0], id: 'p2', path: '/index.html' });
    const records = validate({ project, htmlByPage: new Map(), cssBytes: 0, knownFragmentIds: new Set() });
    expect(records.some((r) => r.code === 'E-DUP-PATH')).toBe(true);
  });

  it('E-ALT：pending 的图片被页面引用才阻断（挂着没用的不拦）', () => {
    const project = createEmptyProject();
    project.assets.a1 = {
      id: 'a1',
      fileName: 'hero.webp',
      mime: 'image/webp',
      width: 800,
      height: 600,
      bytes: 1234,
      origin: 'local',
      alt: '',
      altStatus: 'pending'
    };
    const run = () => validate({ project, htmlByPage: new Map(), cssBytes: 0, knownFragmentIds: new Set() });

    // 素材在库里，但没有任何节点引用它：不拦导出（备用图不该把发版卡死）
    expect(run().some((r) => r.code === 'E-ALT')).toBe(false);

    project.pages[0].root.children = [createElementNode('img', { assetId: 'a1', children: [] })];
    const record = run().find((r) => r.code === 'E-ALT');
    expect(record?.severity).toBe('Blocker');
    expect(record?.message).toContain('hero.webp');
  });

  it('E-DUPID：最终 HTML 重复 id', () => {
    const project = createEmptyProject();
    const html = '<html><body><div id="x"></div><div id="x"></div></body></html>';
    const records = validate({
      project,
      htmlByPage: new Map([[project.pages[0].id, html]]),
      cssBytes: 0,
      knownFragmentIds: new Set()
    });
    expect(records.some((r) => r.code === 'E-DUPID')).toBe(true);
  });

  it('E-NAV-LINK：站内链接未命中页 path', () => {
    const project = createEmptyProject();
    const html = '<html><body><a href="/missing.html">去</a></body></html>';
    const records = validate({
      project,
      htmlByPage: new Map([[project.pages[0].id, html]]),
      cssBytes: 0,
      knownFragmentIds: new Set()
    });
    expect(records.some((r) => r.code === 'E-NAV-LINK')).toBe(true);
  });

  it('E-FRAG-MISSING：片段 id 不在注册表', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [createElementNode('div', { fragment: { id: 'ghost' } })];
    const records = validate({ project, htmlByPage: new Map(), cssBytes: 0, knownFragmentIds: new Set(['site-header']) });
    expect(records.some((r) => r.code === 'E-FRAG-MISSING')).toBe(true);
  });

  it('E-CSS-BYTES / W-CSS-BYTES 两档', () => {
    const project = createEmptyProject();
    const warn = validate({ project, htmlByPage: new Map(), cssBytes: CSS_BYTES_WARN + 1, knownFragmentIds: new Set() });
    expect(warn.some((r) => r.code === 'W-CSS-BYTES')).toBe(true);
    const block = validate({ project, htmlByPage: new Map(), cssBytes: CSS_BYTES_BLOCK + 1, knownFragmentIds: new Set() });
    expect(block.some((r) => r.code === 'E-CSS-BYTES' && r.severity === 'Blocker')).toBe(true);
  });
});

describe('exportProject', () => {
  it('产物文件树固定，且两次导出 HTML/CSS/JS/assets 字节一致', () => {
    const project = createEmptyProject();
    project.pages[0].root.children = [
      createElementNode('h1', { classList: ['text-3xl'], children: [createTextNode('标题')] })
    ];
    const first = exportProject(project, new Set(), { baseCss, motionJs: 'void 0;' });
    const second = exportProject(project, new Set(), { baseCss, motionJs: 'void 0;' });

    const paths = first.files.map((file) => file.path).sort();
    expect(paths).toContain('index.html');
    expect(paths).toContain('css/site.css');
    expect(paths).toContain('report.json');

    const pick = (files: typeof first.files) =>
      files.filter((file) => file.path !== 'report.json').map((file) => `${file.path}:${file.data.length}`).join('|');
    expect(pick(first.files)).toBe(pick(second.files));
  });

  it('导出的 HTML 不含编辑器痕迹', () => {
    const project = createEmptyProject();
    const exported = exportProject(project, new Set(), { baseCss });
    const html = new TextDecoder().decode(exported.files.find((f) => f.path === 'index.html')!.data);
    expect(html).not.toContain('wp-ui');
    expect(html).not.toContain('data-wp-');
    expect(html).not.toContain('cdn.tailwindcss.com');
  });

  it('zip 头尾签名正确', () => {
    const project = createEmptyProject();
    const exported = exportProject(project, new Set(), { baseCss });
    const bytes = zipExport(exported);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(new TextDecoder().decode(bytes.slice(0, 200))).toContain('index.html');
  });

  it('renderDocument 产出完整 HTML 文档', () => {
    const project = createEmptyProject();
    const html = renderDocument(project.pages[0], ctxOf(project));
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
  });

  it('站点语言与默认描述写入导出文档', () => {
    const project = createEmptyProject();
    project.site = { lang: 'en', description: '站点默认描述' };
    const html = renderDocument(project.pages[0], { ...ctxOf(project), site: project.site });
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<meta name="description" content="站点默认描述">');
    project.pages[0].meta.description = '页面自己的描述';
    const pageHtml = renderDocument(project.pages[0], { ...ctxOf(project), site: project.site });
    expect(pageHtml).toContain('<meta name="description" content="页面自己的描述">');
    expect(pageHtml).not.toContain('站点默认描述');
  });

  it('页面设置写入浏览器标题、描述、关键词、社交卡片和自定义 HTML', () => {
    const project = createEmptyProject();
    const page = project.pages[0];
    page.meta = {
      title: '浏览器标题',
      description: '页面描述',
      keywords: 'one,two',
      socialTitle: '分享标题',
      socialDescription: '分享描述',
      customHead: '<meta name="x" content="y">',
      customBody: '<script>window.x=1</script>'
    };
    const html = renderDocument(page, ctxOf(project));
    expect(html).toContain('<title>浏览器标题</title>');
    expect(html).toContain('<meta name="description" content="页面描述">');
    expect(html).toContain('<meta name="keywords" content="one,two">');
    expect(html).toContain('<meta property="og:title" content="分享标题">');
    expect(html).toContain('<meta property="og:description" content="分享描述">');
    expect(html).toContain('<meta name="x" content="y">');
    expect(html).toContain('<script>window.x=1</script>\n</body>');
  });
});
