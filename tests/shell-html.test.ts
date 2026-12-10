/**
 * 外壳模板是纯函数：给一组「洞」，产出骨架 HTML。
 *
 * 这里不测样式，测三件容易回退的事：
 * 1) 绑定层依赖的 id / data-* 一个不少（少了 `bindChrome` 会直接抛 missing）；
 * 2) 文案按纯文本转义，片段按原样插入（转义错位会把 HTML 打坏或漏出标签）；
 * 3) 档位分段控件的当前档标记与图标降级。
 */
import { describe, expect, it } from 'vitest';
import { shellHtml, viewportPresets, viewportSegHtml } from '../src/editor/ui/shellHtml';
import type { DeviceBreakpoint } from '../src/editor/model/devices';

const slots = {
  headerHtml: '<div class="wp-header" data-probe="header"></div>',
  panelsAriaLabel: '面板',
  railTitle: '素材',
  searchPlaceholder: '搜索片段',
  searchAriaLabel: '搜索',
  pasteLabel: '粘贴 HTML',
  viewportHtml: '<button data-viewport="auto">a</button>',
  splittersHtml: '<div id="wp-split-left"></div>',
  canvasAriaLabel: '画布宽度',
  nodeCountLabel: '节点数 · 0',
  classCountLabel: '类名数 · 0',
  headerActionsHtml: '<div class="wp-actions" data-probe="actions"></div>'
};

function render(over: Partial<typeof slots> = {}): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = shellHtml({ ...slots, ...over });
  return host;
}

describe('shellHtml', () => {
  it('绑定层要的节点一个不少', () => {
    const host = render();
    for (const selector of [
      '#wp-rail-tabs',
      '#wp-panel-title',
      '#wp-frag-count',
      '#wp-search',
      '#wp-rail-paste',
      '#wp-frag-list',
      '#wp-viewport-seg',
      '#wp-canvas-meta',
      '#wp-class-meta',
      '#wp-canvas-frame',
      '#wp-canvas',
      '#wp-inspector',
      '#wp-file-json',
      '#wp-file-image',
      '#wp-file-asset'
    ]) {
      expect(host.querySelector(selector), selector).not.toBeNull();
    }
  });

  it('三块片段按原样插入，不再二次转义', () => {
    const host = render();
    expect(host.querySelector('[data-probe="header"]')).not.toBeNull();
    expect(host.querySelector('[data-probe="actions"]')).not.toBeNull();
    expect(host.querySelector('#wp-split-left')).not.toBeNull();
    expect(host.querySelector('[data-viewport="auto"]')).not.toBeNull();
  });

  it('文案按纯文本转义：尖括号不会变成标签', () => {
    const host = render({ railTitle: '<b>素材</b>', pasteLabel: '粘贴 & 保存' });
    expect(host.querySelector('#wp-panel-title')?.innerHTML).toBe('&lt;b&gt;素材&lt;/b&gt;');
    expect(host.querySelector('#wp-panel-title')?.querySelector('b')).toBeNull();
    expect(host.querySelector('#wp-rail-paste')?.textContent).toContain('粘贴 & 保存');
  });

  it('属性位文案转义：引号不会截断 placeholder / aria-label', () => {
    const host = render({ searchPlaceholder: '搜索"片段"', searchAriaLabel: "it's" });
    const input = host.querySelector<HTMLInputElement>('#wp-search')!;
    expect(input.getAttribute('placeholder')).toBe('搜索"片段"');
    expect(input.getAttribute('aria-label')).toBe("it's");
  });

  it('计数 chip 用传入文本，不在这里算数', () => {
    const host = render({ nodeCountLabel: '节点数 · 12', classCountLabel: '类名数 · 3' });
    expect(host.querySelector('#wp-canvas-meta')?.textContent).toBe('节点数 · 12');
    expect(host.querySelector('#wp-class-meta')?.textContent).toBe('类名数 · 3');
  });

  it('不可拖拽时不产生分隔条：空串就真的没有', () => {
    const host = render({ splittersHtml: '' });
    expect(host.querySelector('#wp-split-left')).toBeNull();
  });
});

const devices: DeviceBreakpoint[] = [
  { id: 'sm', label: '手机', width: 375, height: 667, icon: '' },
  { id: 'md', label: '', width: 768 }
] as DeviceBreakpoint[];

describe('viewportPresets', () => {
  it('自适应永远在第一位，其余按设备表顺序', () => {
    const presets = viewportPresets(devices);
    expect(presets.map((preset) => preset.id)).toEqual(['auto', 'sm', 'md']);
    expect(presets[0]).toMatchObject({ id: 'auto', width: 0, label: '自适应' });
  });

  it('高度为 0 或负数按「不限高」处理', () => {
    const presets = viewportPresets([{ id: 'x', label: 'x', width: 100, height: 0 } as DeviceBreakpoint]);
    expect(presets[1].height).toBeUndefined();
  });
});

describe('viewportSegHtml', () => {
  it('当前档带 aria-pressed=true，其余 false', () => {
    const host = document.createElement('div');
    host.innerHTML = viewportSegHtml(viewportPresets(devices), 'sm');
    const pressed = [...host.querySelectorAll('[data-viewport]')].map((el) => [
      el.getAttribute('data-viewport'),
      el.getAttribute('aria-pressed')
    ]);
    expect(pressed).toEqual([
      ['auto', 'false'],
      ['sm', 'true'],
      ['md', 'false']
    ]);
  });

  it('有图标就用图标，没有则用标签；title 里带尺寸', () => {
    const host = document.createElement('div');
    host.innerHTML = viewportSegHtml(
      [
        { id: 'icon', label: '手机', width: 375, height: 667, icon: '<svg data-icon></svg>' },
        { id: 'text', label: '平板', width: 768 }
      ],
      'icon'
    );
    const [iconBtn, textBtn] = [...host.querySelectorAll('[data-viewport]')];
    expect(iconBtn.querySelector('[data-icon]')).not.toBeNull();
    expect(iconBtn.className).toBe('wp-seg-icon');
    expect(iconBtn.getAttribute('title')).toBe('手机 · 375×667');
    expect(textBtn.textContent).toBe('平板');
    expect(textBtn.className).toBe('');
    expect(textBtn.getAttribute('title')).toBe('平板 · 768px');
  });

  it('自适应档没有尺寸，title 退回 id', () => {
    const host = document.createElement('div');
    host.innerHTML = viewportSegHtml([{ id: 'auto', label: '', width: 0 }], 'auto');
    const button = host.querySelector('[data-viewport="auto"]')!;
    expect(button.getAttribute('title')).toBe('auto');
    expect(button.textContent).toBe('auto');
  });
});
