/** 自定义面板区模板：按钮态 / 属性透传 / 插件内容三来源 */
import { describe, expect, it } from 'vitest';
import { panelSectionHtml } from '../src/editor/ui/panelSection';
import type { PanelRenderContext, RailPanel } from '../src/editor/ui/panels';

function makePanel(over: Partial<RailPanel> = {}): RailPanel {
  return {
    id: 'acme',
    label: '我的面板',
    icon: '',
    visible: true,
    buttons: [],
    ...over
  } as RailPanel;
}

function makeInput(over: Partial<Parameters<typeof panelSectionHtml>[0]> = {}) {
  const pending: Array<{ panelId: string; node: HTMLElement }> = [];
  return {
    pending,
    input: {
      panel: makePanel(),
      pending,
      t: (path: string) => path,
      isCommandActive: () => false,
      hostPanelHtml: () => '',
      renderContext: {} as PanelRenderContext,
      ...over
    }
  };
}

describe('panelSectionHtml', () => {
  it('无按钮无内容时只出外壳，不渲染内容区', () => {
    const { input } = makeInput();
    const html = panelSectionHtml(input);
    expect(html).toContain('data-panel="acme"');
    expect(html).not.toContain('wp-panel-btns');
    expect(html).not.toContain('wp-panel-custom');
  });

  it('按钮带命令激活态、属性透传与图标', () => {
    const { input } = makeInput({
      panel: makePanel({
        buttons: [
          {
            id: 'add',
            label: '新增',
            command: 'page.add',
            icon: '+',
            title: '新增页面',
            attributes: { 'data-x': '1"' }
          }
        ]
      }),
      isCommandActive: (command) => command === 'page.add'
    });
    const html = panelSectionHtml(input);
    expect(html).toContain('data-panel-btn="acme::add"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('title="新增页面"');
    expect(html).toContain('data-x="1&quot;"'); // 属性值已转义
    expect(html).toContain('<span aria-hidden="true">+</span>');
  });

  it('宿主内置面板优先于插件 render', () => {
    const { input } = makeInput({
      panel: makePanel({ render: () => '<p>plugin</p>' }),
      hostPanelHtml: (id) => (id === 'pages' ? '<p>builtin</p>' : '')
    });
    const html = panelSectionHtml({ ...input, panel: makePanel({ id: 'pages', render: () => '<p>plugin</p>' }) });
    expect(html).toContain('<p>builtin</p>');
    expect(html).not.toContain('<p>plugin</p>');
  });

  it('插件返回字符串直接进内容区', () => {
    const { input } = makeInput({ panel: makePanel({ render: () => '<p>plugin</p>' }) });
    const html = panelSectionHtml(input);
    expect(html).toContain('data-panel-custom="acme"');
    expect(html).toContain('<p>plugin</p>');
  });

  it('插件返回 DOM 节点：只登记待挂载，不拼进 HTML', () => {
    const node = document.createElement('div');
    node.textContent = 'node';
    const { input, pending } = makeInput({ panel: makePanel({ render: () => node }) });
    const html = panelSectionHtml(input);
    expect(pending).toEqual([{ panelId: 'acme', node }]);
    expect(html).not.toContain('node</div>');
    // 仍要给出挂载点，否则宿主无处 append
    expect(html).toContain('data-panel-custom="acme"');
  });

  it('插件 id 与标签里的特殊字符被转义', () => {
    const { input } = makeInput({ panel: makePanel({ id: 'a"b', label: '<x>' }) });
    const html = panelSectionHtml(input);
    expect(html).toContain('data-panel="a&quot;b"');
  });
});
