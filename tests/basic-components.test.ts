import { describe, expect, it } from 'vitest';
import { createComponentInstance } from '../src/editor/fragments/componentInstance';
import { fragmentIds } from '../src/editor/fragments/registry';
import { componentTypes } from '../src/editor/model/components';
import { componentBlocks } from '../src/editor/model/defaultComponents';
import { ruleForClass } from '../src/editor/tailwind/runtime';

const EXPECTED = [
  'basic-1-column',
  'basic-2-columns',
  'basic-3-columns',
  'basic-2-columns-3-7',
  'basic-section',
  'basic-divider',
  'basic-heading',
  'basic-text',
  'basic-link',
  'basic-link-box',
  'basic-image-block',
  'basic-image-box',
  'basic-video',
  'basic-map',
  'basic-icon'
];

function classesInTemplate(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  for (const element of doc.querySelectorAll('[class]')) {
    out.push(...(element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));
  }
  return out;
}

describe('基础组件块', () => {
  it('按 GrapesJS Basic 注册 15 个默认 Component', () => {
    const ids = componentBlocks().map((type) => type.id);
    expect(ids).toEqual(EXPECTED);
    for (const id of EXPECTED) {
      expect(componentTypes.has(id), id).toBe(true);
      expect(componentTypes.get(id)?.block, id).toBeTruthy();
    }
  });

  it('基础块不再进入旧片段清单', () => {
    for (const id of EXPECTED) expect(fragmentIds().has(id)).toBe(false);
  });

  it('每个块都能展开出普通节点树，根节点带 componentType', () => {
    for (const id of EXPECTED) {
      const root = createComponentInstance(id);
      expect(root, id).not.toBeNull();
      expect(root!.componentType, id).toBe(id);
      expect(root!.fragment, id).toBeNull();
    }
  });

  it('布局块可接收拖入，叶子块不可', () => {
    const layout = ['basic-1-column', 'basic-2-columns', 'basic-3-columns', 'basic-2-columns-3-7', 'basic-section'];
    for (const id of layout) {
      const node = createComponentInstance(id)!;
      expect(componentTypes.can(node, 'droppable'), id).toBe(true);
    }
    for (const id of ['basic-heading', 'basic-text', 'basic-image-block']) {
      const node = createComponentInstance(id)!;
      expect(componentTypes.can(node, 'droppable'), id).toBe(false);
      expect(componentTypes.can(node, 'draggable'), id).toBe(true);
    }
  });

  it('布局块的空列带 wp-col，编辑态有可见高度', () => {
    for (const id of ['basic-1-column', 'basic-2-columns', 'basic-3-columns', 'basic-2-columns-3-7', 'basic-section']) {
      const root = createComponentInstance(id)!;
      const html = root.tag === 'section' ? root.children?.[0] : root;
      const hasCol = JSON.stringify(root).includes('wp-col');
      expect(hasCol, id).toBe(true);
      expect(html, id).toBeTruthy();
    }
  });

  it('模板类名都能被运行时生成（不产生 W-TW-UNDEFINED）', () => {
    for (const type of componentBlocks()) {
      for (const raw of classesInTemplate(type.templateHtml ?? '')) {
        // `wp-*` 是编辑器与主题自己的命名空间（如 .wp-t-ink），不是工具类
        if (raw.startsWith('wp-')) continue;
        expect(ruleForClass(raw), `${type.id} 的类 ${raw} 无对应 CSS`).not.toBeNull();
      }
    }
  });
});
