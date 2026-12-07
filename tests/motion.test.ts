import { describe, expect, it } from 'vitest';
import { createElementNode, createEmptyProject } from '../src/editor/model/project';
import type { AnimSpec, Project } from '../src/editor/model/types';
import { animAttrs, defaultAnim, MOTION_JS, withAnim } from '../src/editor/motion/motion';
import { renderDocument } from '../src/editor/render/renderNode';
import { baseCss } from '../src/editor/styles/base';

function projectWithAnim(anim: AnimSpec): Project {
  const project = createEmptyProject();
  const node = createElementNode('section', { classList: ['p-6'], anim });
  project.pages[0].root.children = [node];
  return project;
}

describe('motion', () => {
  it('导出模式挂 data-wp-*，编辑模式不挂', () => {
    const project = projectWithAnim(defaultAnim());
    const exportHtml = renderDocument(project.pages[0], { mode: 'export', nav: project.nav, assets: project.assets, overrides: new Map() });
    expect(exportHtml).toContain('data-wp-anim="fade-up"');
    expect(exportHtml).toContain('data-wp-trigger="scroll"');
    expect(exportHtml).toContain('data-wp-once');
    const editorHtml = renderDocument(project.pages[0], { mode: 'editor', nav: project.nav, assets: project.assets, overrides: new Map() });
    expect(editorHtml).not.toContain('data-wp-anim');
  });

  it('无 anim 的节点不出属性；load 触发不写 once', () => {
    const project = createEmptyProject();
    const plain = createElementNode('p');
    project.pages[0].root.children = [plain];
    const html = renderDocument(project.pages[0], { mode: 'export', nav: project.nav, assets: project.assets, overrides: new Map() });
    expect(html).not.toContain('data-wp-anim');
    const load = animAttrs({ ...defaultAnim(), trigger: 'load', once: true });
    expect(load).not.toContain('data-wp-once');
  });

  it('5 预设 × 3 触发都能拼出属性', () => {
    const presets: AnimSpec['preset'][] = ['fade-up', 'fade-in', 'scale-in', 'slide-left', 'slide-right'];
    const triggers: AnimSpec['trigger'][] = ['load', 'scroll', 'hover'];
    for (const preset of presets) {
      for (const trigger of triggers) {
        const attrs = animAttrs({ ...defaultAnim(), preset, trigger });
        expect(attrs).toContain(`data-wp-anim="${preset}"`);
        expect(attrs).toContain(`data-wp-trigger="${trigger}"`);
      }
    }
  });

  it('withAnim 只改首个起始标签', () => {
    const html = withAnim('<section class="a"><div></div></section>', defaultAnim());
    expect(html.startsWith('<section data-wp-anim')).toBe(true);
    expect(html.match(/data-wp-anim/g)).toHaveLength(1);
  });

  it('motion.js ≤ 3KB，base.css 含初值与降级规则', () => {
    expect(new TextEncoder().encode(MOTION_JS).length).toBeLessThanOrEqual(3072);
    expect(baseCss).toContain('html.wp-motion [data-wp-anim]');
    expect(baseCss).toContain('prefers-reduced-motion');
  });
});
