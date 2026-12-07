/**
 * 受限模式（§6.3）与粘贴告警码（§6.1）落地验证。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { exportProject } from '../src/editor/export/exportProject';
import { createFragmentFromHtml } from '../src/editor/fragments/createFromHtml';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';
import { applyIntent } from '../src/editor/render/intent';
import { collectClassNames, renderDocument, type RenderContext } from '../src/editor/render/renderNode';
import { probeTailwindRuntime } from '../src/editor/runtime/probe';
import { sanitizeHtml, sanitizeInlineStyle } from '../src/editor/sanitize/sanitizeHtml';
import { validate } from '../src/editor/validate/validators';

const realCSS = (globalThis as { CSS?: unknown }).CSS;
afterEach(() => {
  (globalThis as { CSS?: unknown }).CSS = realCSS;
});

describe('Tailwind 运行时探针', () => {
  it('jsdom 没有真实样式计算 → 判失败（降级受限）', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const available = await probeTailwindRuntime(host, { timeoutMs: 100, intervalMs: 10 });
    host.remove();
    expect(available).toBe(false);
  });
});

describe('受限模式的意图落点', () => {
  it('restricted 时 Tailwind 节点也落覆盖类，不碰 utility 类', () => {
    const node = createElementNode('section', { classList: ['px-6', 'py-4'] });
    node.intent = { paddingX: 'md' };
    const normal = applyIntent(node, node.intent);
    const restricted = applyIntent(node, node.intent, true);
    expect(normal.classList.join(' ')).not.toBe(node.classList.join(' '));
    expect(restricted.classList).toEqual(node.classList);
    expect(restricted.decls).toContain('padding-left: 16px;');
    // collectClassNames 不把受限态的新 utility 类算进去
    expect(collectClassNames(node, true)).not.toContain('px-4');
  });

  it('renderDocument 受限时不链接 utilities.css', () => {
    const project = createEmptyProject();
    const page = project.pages[0];
    page.root.children = [createElementNode('section', { classList: ['px-6'], children: [] })];
    const ctx: RenderContext = {
      mode: 'export',
      nav: project.nav,
      assets: project.assets,
      overrides: new Map(),
      restricted: true
    };
    const html = renderDocument(page, ctx);
    expect(html).not.toContain('css/utilities.css');
    // 覆盖类仍然链接，样式不丢
    expect(html).toContain('css/site.css');
  });
});

describe('受限模式导出', () => {
  it('不产出空 utilities.css，report 记 runtimeMode=restricted', () => {
    const project: Project = createEmptyProject();
    project.pages[0].root.children = [createElementNode('section', { classList: ['p-4'], children: [] })];
    const exported = exportProject(project, new Set(), {
      utilitiesCss: '/* 本来有 3KB */',
      baseCss: 'body { margin: 0 }',
      runtimeMode: 'restricted'
    });
    const paths = exported.files.map((file) => file.path);
    expect(paths).not.toContain('css/utilities.css');
    expect(exported.report.runtimeMode).toBe('restricted');
    expect(exported.report.cssBytes).toBeGreaterThan(0);
  });
});

describe('粘贴告警码', () => {
  it('W-BTN-HREF-DROP：非法 data-href 记录下来', () => {
    const result = sanitizeHtml('<div><button data-href="javascript:alert(1)">点我</button></div>');
    expect(result.warnings.some((item) => item.code === 'W-BTN-HREF-DROP')).toBe(true);
    expect(result.warnings.find((item) => item.code === 'W-BTN-HREF-DROP')!.detail).toContain('javascript');
  });

  it('W-INLINE-DROP：颜色声明过不了 CSS.supports 时丢弃并记录', () => {
    (globalThis as { CSS?: unknown }).CSS = { supports: () => false };
    const result = sanitizeHtml('<div><p style="color: notacolor; padding-top: 8px">字</p></div>');
    const warning = result.warnings.find((item) => item.code === 'W-INLINE-DROP');
    expect(warning).toBeDefined();
    expect(warning!.detail).toContain('color: notacolor');
    // 非颜色声明不受牵连（属性整体是否保留是另一条策略，这里只看声明级判定）
    const kept = sanitizeInlineStyle('color: notacolor; padding-top: 8px', { tag: 'p' });
    expect(kept.css).toContain('padding-top: 8px');
    expect(kept.css).not.toContain('notacolor');
    expect(result.html).not.toContain('notacolor');
  });

  it('合法颜色不记告警', () => {
    (globalThis as { CSS?: unknown }).CSS = { supports: () => true };
    const result = sanitizeHtml('<div><p style="color: #0d9488">字</p></div>');
    expect(result.warnings).toHaveLength(0);
  });

  it('粘贴建片段：剥离脚本 + 按钮转换 → lostInteraction 计数', () => {
    const result = createFragmentFromHtml({
      name: '交互区块',
      group: 'content',
      html: '<section><script>console.log(1)</script><button>没有链接的按钮</button><p>{{param.copy}}</p></section>'
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fragment.lostInteraction).toEqual({ scripts: 1, buttons: 1 });
    expect(result.record.lostInteraction).toEqual({ scripts: 1, buttons: 1 });
  });

  it('无脚本无按钮 → 不带提示字段', () => {
    const result = createFragmentFromHtml({ name: '静态区块', group: 'content', html: '<section><p>纯文字</p></section>' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fragment.lostInteraction).toBeUndefined();
  });
});

describe('校验报告合并粘贴告警', () => {
  function projectWithWarnings(): Project {
    const project = createEmptyProject();
    project.sanitize = { scripts: 2, tags: 0, attrs: 0, styles: 0, comments: 0, buttons: 1, lazy: 0 };
    project.pasteWarnings = [
      { code: 'W-INLINE-DROP', detail: '<p> { color: nope }', at: '2026-12-08T00:00:00.000Z' },
      { code: 'W-BTN-HREF-DROP', detail: 'javascript:x', at: '2026-12-08T00:00:00.000Z' },
      { code: 'W-ALT-CONFLICT', detail: 'photo.webp 已有 alt「图」≠ 粘贴带 alt「风景」', assetId: 'a_1', at: '2026-12-08T00:00:00.000Z' }
    ];
    return project;
  }

  it('W-SCRIPT 只记 Info，不进 Blocker', () => {
    const project = projectWithWarnings();
    const records = validate({ project, htmlByPage: new Map(), cssBytes: 0, knownFragmentIds: new Set() });
    const script = records.find((item) => item.code === 'W-SCRIPT');
    expect(script?.severity).toBe('Info');
    expect(script?.detail).toMatchObject({ scripts: 2, buttons: 1 });
  });

  it('三条告警码都进报告，细节与资产 id 保留', () => {
    const project = projectWithWarnings();
    const records = validate({ project, htmlByPage: new Map(), cssBytes: 0, knownFragmentIds: new Set() });
    const codes = records.map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining(['W-INLINE-DROP', 'W-BTN-HREF-DROP', 'W-ALT-CONFLICT']));
    const conflict = records.find((item) => item.code === 'W-ALT-CONFLICT');
    expect(conflict?.detail).toMatchObject({ asset: 'a_1' });
    expect(records.filter((item) => item.severity === 'Blocker')).toHaveLength(0);
  });

  it('导出时告警随 report.json 一起落盘', () => {
    const project = projectWithWarnings();
    project.pages[0].root.children = [createTextNode('hi')];
    const exported = exportProject(project, new Set(), {});
    const report = exported.files.find((file) => file.path === 'report.json');
    expect(report).toBeDefined();
    const parsed = JSON.parse(new TextDecoder().decode(report!.data)) as { validations: { code: string }[] };
    expect(parsed.validations.some((item) => item.code === 'W-BTN-HREF-DROP')).toBe(true);
  });
});
