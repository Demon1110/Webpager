/**
 * 检查器视图单测：模板是纯函数，直接喂数据断言结构，不启动 EditorApp。
 */
import { describe, expect, it } from 'vitest';
import type { AssetMeta, ElementNode } from '../src/editor/model/types';
import {
    elementInspectorHtml,
    elementPropsInspectorHtml,
    inspectorHeadHtml,
    inspectorTabsHtml,
    pageInspectorHtml,
    pluginInspectorHtml,
    themeInspectorHtml,
    type ElementInspectorInput,
    type ElementPropsInspectorInput
} from '../src/editor/ui/inspector';

const t = (path: string, params?: Record<string, string | number>) =>
  params?.count !== undefined ? `${path}:${params.count}` : path;

function node(overrides: Partial<ElementNode> = {}): ElementNode {
  return {
    id: 'n1',
    kind: 'element',
    tag: 'section',
    attrs: {},
    classList: [],
    ...overrides
  } as ElementNode;
}

function elementInput(overrides: Partial<ElementInspectorInput> = {}): ElementInspectorInput {
  return {
    t,
    node: node(),
    fragment: null,
    sourceFragmentName: null,
    asset: null,
    features: { saveFragment: true },
    breakpoints: [{ id: 'sm', label: '手机', width: 375, range: '(max-width: 640px)' }],
    classHiddenBpIds: [],
    breakpointLabel: (bp) => `${bp} 档`,
    imageReplaceable: false,
    deinteractedNotice: '',
    tabs: '<div class="wp-insp-tabs"></div>',
    classPanel: '<section data-panel="class">类名</section>',
    cssPanel: '<section data-panel="css">属性</section>',
    textPanel: '<section data-panel="text">文字</section>',
    ...overrides
  };
}

function propsInput(overrides: Partial<ElementPropsInspectorInput> = {}): ElementPropsInspectorInput {
  return {
    t,
    node: node(),
    sourceFragmentName: null,
    tabs: '<div class="wp-insp-tabs"></div>',
    attrsPanel: '<details data-panel="attrs">属性表</details>',
    ...overrides
  };
}

describe('检查器页签与外壳', () => {
  it('内置页签 + 插件页签，未选中时元素页与属性页都禁用', () => {
    const html = inspectorTabsHtml({
      t,
      activeTab: 'page',
      hasElement: false,
      pluginTabs: [{ id: 'seo', label: 'SEO', title: 'SEO 设置' }, { id: 'need', label: '需要选中', title: 'x', needsSelection: true }]
    });
    expect(html).toContain('data-insp-tab="page"');
    expect(html).toContain('data-insp-tab="theme"');
    expect(html).toContain('data-insp-tab="element"');
    expect(html).toContain('data-insp-tab="props"');
    expect(html).toContain('data-insp-tab="plugin:seo"');
    expect(html).toContain('data-insp-tab="plugin:need"');
    // 元素页、属性页、needsSelection 插件页三处禁用
    expect(html).toMatch(/aria-selected="true" aria-label="tabs\.page"/);
    expect(html.match(/disabled/g)?.length).toBe(3);
    // 属性页签紧挨着元素设置
    expect(html.indexOf('data-insp-tab="element"')).toBeLessThan(html.indexOf('data-insp-tab="props"'));
    expect(html.indexOf('data-insp-tab="props"')).toBeLessThan(html.indexOf('data-insp-tab="plugin:seo"'));
  });

  it('showTheme=false 时右检查器不再出现主题页签', () => {
    const html = inspectorTabsHtml({ t, activeTab: 'element', hasElement: true, showTheme: false, pluginTabs: [] });
    expect(html).not.toContain('data-insp-tab="theme"');
    expect(html).toContain('data-insp-tab="element"');
  });

  it('头部只有标题与副标题，不放节点操作按钮', () => {
    const html = inspectorHeadHtml({ title: '&lt;div&gt;', sub: 'n1' });
    expect(html).toContain('wp-inspector-head');
    expect(html).not.toContain('wp-inspector-head-row');
    expect(html).not.toContain('wp-node-actions');
    // 节点操作只留在画布悬浮工具条与快捷键上
    expect(elementInspectorHtml(elementInput())).not.toContain('data-node-action');
  });

  it('页面模式拼上页面设置与导航编辑器', () => {
    const html = pageInspectorHtml({
      t,
      elementTag: null,
      tabs: '<div class="tabs"></div>',
      pageSettings: '<section id="page-settings"></section>',
      navEditor: '<section id="nav-editor"></section>'
    });
    expect(html).toContain('id="page-settings"');
    expect(html).toContain('id="nav-editor"');
    expect(html).toContain('未选中节点');
  });

  it('主题模式包一层 wp-insp-theme', () => {
    const html = themeInspectorHtml({ t, elementTag: 'p', tabs: '<div class="tabs"></div>', themePanel: '<div id="theme-panel"></div>' });
    expect(html).toContain('wp-insp-theme');
    expect(html).toContain('id="theme-panel"');
  });

  it('插件模式：插槽内容原样落进正文区', () => {
    const html = pluginInspectorHtml({
      t,
      label: 'SEO',
      elementTag: 'div',
      tabs: '<div class="tabs"></div>',
      slotItemHtml: '<span class="wp-slot-item" data-slot-item="seo">正文</span>'
    });
    expect(html).toContain('id="wp-insp-plugin-body"');
    expect(html).toContain('data-slot-item="seo"');
    expect(html).toContain('当前选中 &lt;div&gt;');
  });
});

describe('属性页签', () => {
  it('头部沿用节点标签，正文只放属性段', () => {
    const html = elementPropsInspectorHtml(propsInput());
    expect(html).toContain('&lt;section&gt;');
    expect(html).toContain('data-panel="attrs"');
    expect(html).toContain('wp-insp-props');
    // 样式与类名留在元素设置页，不在这里出现
    expect(html).not.toContain('data-panel="css"');
    expect(html).not.toContain('data-panel="class"');
  });

  it('副标题带片段来源', () => {
    const html = elementPropsInspectorHtml(propsInput({ sourceFragmentName: '英雄区' }));
    expect(html).toContain('来自 英雄区');
  });
});

describe('元素面板', () => {
  it('图层、三个子面板按顺序插入，头部不再有节点操作按钮', () => {
    const html = elementInspectorHtml(elementInput());
    expect(html).toContain('id="wp-layer-name"');
    expect(html).toContain('id="wp-layer-locked"');
    expect(html).toContain('id="wp-layer-visible"');
    const order = ['data-panel="class"', 'data-panel="css"', 'data-panel="text"'].map((needle) => html.indexOf(needle));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // 属性段搬去独立页签后，元素页不再出现
    expect(html).not.toContain('data-panel="attrs"');
    expect(html).not.toContain('data-node-action');
    // 页签条在头部之上（title 置顶，节点名/id 跟在下面）
    expect(html.indexOf('wp-insp-tabs')).toBeLessThan(html.indexOf('wp-inspector-head'));
  });

  it('片段实例多出参数与插槽，且不再显示响应式隐藏', () => {
    const html = elementInspectorHtml(
      elementInput({
        node: node({ fragment: { id: 'hero', at: 'x' } as never, sourceFragmentId: 'hero' }),
        fragment: {
          params: [{ key: 'title', label: '标题', type: 'text' }],
          slots: [{ name: 'body', label: '内容', maxItems: 3 }]
        },
        sourceFragmentName: '英雄区'
      })
    );
    expect(html).toContain('data-prop="title"');
    expect(html).toContain('内容 · 0/3');
    expect(html).toContain('来自 英雄区');
    expect(html).not.toContain('section.responsiveHidden');
  });

  it('响应式段列出断点勾选，并提示类名冲突', () => {
    const html = elementInspectorHtml(elementInput({ node: node({ hidden: ['sm'] }), classHiddenBpIds: ['md'] }));
    expect(html).toContain('data-hidden="sm"');
    expect(html).toMatch(/data-hidden="sm" checked/);
    expect(html).toContain('sm 档');
    expect(html).toContain('md:hidden');
  });

  it('更换图片按钮按节点类型与可替换性出现', () => {
    expect(elementInspectorHtml(elementInput())).not.toContain('data-action="replace-image"');
    expect(elementInspectorHtml(elementInput({ imageReplaceable: true }))).toContain('data-action="replace-image"');
    expect(elementInspectorHtml(elementInput({ node: node({ tag: 'img' }) }))).toContain('data-action="replace-image"');
  });

  it('另存为片段按特性开关出现', () => {
    expect(elementInspectorHtml(elementInput())).toContain('data-action="save-fragment"');
    expect(elementInspectorHtml(elementInput({ features: { saveFragment: false } }))).not.toContain('data-action="save-fragment"');
  });

  it('图片节点带素材时出现 alt 面板', () => {
    const asset = {
      id: 'a1',
      fileName: 'x.png',
      alt: '主图',
      altStatus: 'pending',
      mime: 'image/png',
      bytes: 4096,
      width: 800,
      height: 600
    } as unknown as AssetMeta;
    const html = elementInspectorHtml(elementInput({ node: node({ tag: 'img', assetId: 'a1' }), asset }));
    expect(html).toContain('id="wp-alt"');
    expect(html).toContain('wp-chip--error');
    expect(html).toContain('800×600 · 4KB');
  });

  it('无动效时只给提示，有动效时出现触发与参数', () => {
    const none = elementInspectorHtml(elementInput());
    expect(none).toContain('选择预设后出现触发方式与时长。');
    const withAnim = elementInspectorHtml(
      elementInput({
        node: node({ anim: { preset: 'fade', trigger: 'load', delayMs: 100, durationMs: 600, easing: 'ease-out', once: false } as never })
      })
    );
    expect(withAnim).toContain('data-anim="preset"');
    expect(withAnim).toContain('data-anim="delayMs"');
    expect(withAnim).toContain('data-anim="once"');
  });
});