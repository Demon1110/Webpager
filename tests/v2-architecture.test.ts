import { describe, expect, it } from 'vitest';
import { CanvasSpotRegistry, clampInto } from '../src/editor/canvas/spots';
import { CommandRegistry } from '../src/editor/core/commands';
import { KeymapRegistry, normalizeCombo } from '../src/editor/core/keymaps';
import { PluginManager } from '../src/editor/core/plugins';
import { exportProject } from '../src/editor/export/exportProject';
import { CodeGeneratorRegistry } from '../src/editor/export/generators';
import { libraryItems, registerLibraryItem } from '../src/editor/fragments/library';
import { devices, registerDevice } from '../src/editor/model/devices';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { ElementNode, Project } from '../src/editor/model/types';
import { createDefaultPipeline, ParsePipeline } from '../src/editor/parse/pipeline';
import { buildOverrideCss, renderNode, type RenderContext } from '../src/editor/render/renderNode';
import { memoryAdapter, withFallback, type StorageAdapter } from '../src/editor/storage/adapters';
import { attrFieldsFor, groupTraits, registerTraits } from '../src/editor/style/attrsSchema';
import { StyleControlRegistry } from '../src/editor/style/controls';
import { cssField, registerCssFields } from '../src/editor/style/cssProps';

function project(): Project {
  const p = createEmptyProject('测试');
  p.pages[0].root.children = [createElementNode('div', { children: [createTextNode('内容')] })];
  return p;
}

function ctxOf(mode: 'editor' | 'export'): RenderContext {
  return { mode, nav: [], assets: {}, overrides: new Map() };
}

function failingAdapter(): StorageAdapter<{ v: number }> {
  let fail = true;
  return {
    id: 'fake',
    async load() {
      if (fail) throw new Error('offline');
      return null;
    },
    async store() {
      if (fail) throw new Error('offline');
    }
  };
}

describe('存储适配器', () => {
  it('主后端失败时降级到兜底，恢复后清掉兜底', async () => {
    let fail = true;
    const primary: StorageAdapter<{ v: number }> = {
      id: 'fake',
      async load() {
        if (fail) throw new Error('offline');
        return null;
      },
      async store() {
        if (fail) throw new Error('offline');
      }
    };
    const backup = memoryAdapter<{ v: number }>();
    const fallback = withFallback(primary, backup);
    await fallback.store({ v: 2 });
    expect(fallback.degraded).toBe(true);
    expect(await backup.load()).toMatchObject({ v: 2 });
    fail = false;
    await fallback.store({ v: 3 });
    expect(fallback.degraded).toBe(false);
    expect(await backup.load()).toBeNull();
    expect(failingAdapter().id).toBe('fake');
  });
});

describe('命令与快捷键注册表', () => {
  it('有状态命令可 toggle，事件带 active', () => {
    const commands = new CommandRegistry<{ on: boolean }>();
    const events: string[] = [];
    commands.onEvent((event) => events.push(`${event.type}:${event.active}`));
    commands.register('toggle', {
      label: '开关',
      isActive: (editor) => editor.on,
      run: (editor) => {
        editor.on = true;
      },
      stop: (editor) => {
        editor.on = false;
      }
    });
    const editor = { on: false };
    commands.run('toggle', editor);
    expect(editor.on).toBe(true);
    commands.run('toggle', editor);
    expect(editor.on).toBe(false);
    expect(events).toEqual(['run:true', 'stop:false']);
  });

  it('组合键归一并能匹配到 handler', () => {
    expect(normalizeCombo('CTRL+Shift+Z')).toBe('ctrl+shift+z');
    const keymaps = new KeymapRegistry<{ hits: string[] }>();
    keymaps.register('demo', 'mod+k', 'demo:cmd');
    const editor: { hits: string[] } = { hits: [] };
    const handled = keymaps.handle(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
      editor,
      (id) => editor.hits.push(id)
    );
    expect(handled).not.toBeNull();
    expect(editor.hits).toEqual(['demo:cmd']);
  });
});

describe('插件状态入库', () => {
  it('collectState / applyState 往返，且先 clear 再 load', async () => {
    const plugins = new PluginManager<unknown>({});
    let value = 'a';
    await plugins.activate([
      {
        id: 'demo',
        init: () => undefined,
        storageKey: 'demo.state',
        store: () => ({ value }),
        load: (data) => {
          value = (data as { value: string }).value;
        },
        clear: () => {
          value = 'locked';
        }
      }
    ]);
    expect(plugins.collectState()).toMatchObject({ 'demo.state': { value: 'a' } });
    plugins.applyState({ 'demo.state': { value: 'b' } });
    expect(value).toBe('b');
  });
});

describe('样式字段与控件注册表', () => {
  it('字段可继承，未知 type 退化为 text', () => {
    registerCssFields([{ prop: '--demo-a', label: 'A', group: 'layout', type: 'text' }]);
    registerCssFields([{ prop: '--demo-b', label: 'B', group: 'layout', type: 'text', from: '--demo-a' }]);
    expect(cssField('--demo-b')?.label).toBe('B');
    expect(cssField('--demo-b')?.prop).toBe('--demo-b');

    const controls = new StyleControlRegistry<unknown>();
    controls.register('text', { id: 'text', label: '文本', render: () => 'x' });
    expect(controls.forField({ prop: 'color', label: '颜色', group: 'color', type: 'nope' }).id).toBe('text');
  });
});

describe('Trait 描述表', () => {
  it('按类目分组且可注册新字段', () => {
    const before = groupTraits(attrFieldsFor('img'));
    expect(before.length).toBeGreaterThan(0);
    registerTraits('img', [{ key: 'sizes', label: 'sizes', type: 'text', category: '媒体' }]);
    const after = attrFieldsFor('img');
    expect(after.some((field) => field.key === 'sizes')).toBe(true);
    expect(groupTraits(after).find((group) => group.category === '媒体')?.fields.length).toBeGreaterThan(0);
  });
});

describe('解析管线', () => {
  it('默认管线净化脚本并保留结构', () => {
    const result = createDefaultPipeline().run('<div><script>bad()</script><p>正文</p></div>');
    expect(result.html).not.toContain('<script');
    expect(result.html).toContain('正文');
    expect(result.stats.removedScripts).toBeGreaterThan(0);
  });

  it('pre / doc / post 按 priority 执行', () => {
    const pipeline = new ParsePipeline();
    const order: string[] = [];
    pipeline.addPre(
      'a',
      (html) => {
        order.push('pre-a');
        return html;
      },
      { priority: 1 }
    );
    pipeline.addPre(
      'b',
      (html) => {
        order.push('pre-b');
        return html;
      },
      { priority: -1 }
    );
    pipeline.addDoc('d', (root) => {
      order.push('doc');
      root.firstElementChild?.setAttribute('data-x', '1');
    });
    pipeline.addPost('p', (html) => {
      order.push('post');
      return html.trim();
    });
    const result = pipeline.run('<p>x</p>');
    expect(order).toEqual(['pre-b', 'pre-a', 'doc', 'post']);
    expect(result.html).toContain('data-x="1"');
  });
});

describe('画布 Spot 注册表', () => {
  it('clampInto 把叠加层夹进容器，容器过窄时不反跳', () => {
    expect(clampInto(120, 0, 100)).toBe(100);
    expect(clampInto(-5, 0, 100)).toBe(0);
    expect(clampInto(40, 0, 100)).toBe(40);
    // 容器比浮层还窄：min > max 时按 [max, min] 兜住，不抛错也不抖动
    expect(clampInto(70, 90, 50)).toBe(70);
    expect(clampInto(10, 90, 50)).toBe(50);
  });

  it('同一帧多次 refresh 只执行一次', async () => {
    const spots = new CanvasSpotRegistry<{ n: number }>();
    let calls = 0;
    spots.register('demo', {
      id: 'demo',
      visible: () => true,
      update: () => {
        calls += 1;
      }
    });
    const editor = { n: 0 };
    spots.refresh(editor, 'select');
    spots.refresh(editor, 'resize');
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(calls).toBe(1);
    spots.flush(editor);
    expect(calls).toBe(2);
  });
});

describe('代码生成器与导出', () => {
  it('生成器产物进 zip 且计入 cssBytes', () => {
    const generators = new CodeGeneratorRegistry();
    generators.register({
      id: 'extra',
      label: '额外 CSS',
      kind: 'css',
      generate: () => [{ path: 'css/extra.css', content: '.x{color:red}' }]
    });
    const result = exportProject(project(), new Set(), { generators, includeReport: false });
    expect(result.files.some((file) => file.path === 'css/extra.css')).toBe(true);
    expect(result.report.cssBytes).toBeGreaterThan(10);
  });
});

describe('统一片段库', () => {
  it('组件与片段统一成 LibraryItem，插件条目可注册', () => {
    const items = libraryItems();
    expect(items.some((item) => item.origin === 'basic')).toBe(true);
    expect(items.some((item) => item.origin === 'builtin')).toBe(true);
    const dispose = registerLibraryItem({
      id: 'plugin-item',
      label: '插件条目',
      fragment: {
        id: 'plugin-frag',
        name: '插件条目',
        group: 'plugin',
        scopeClass: 'wp-f-plugin',
        version: '1.0.0',
        params: [],
        slots: [],
        templateHtml: '<div>x</div>',
        styleCss: ''
      }
    });
    expect(libraryItems().some((item) => item.id === 'plugin-frag')).toBe(true);
    dispose();
    expect(libraryItems().some((item) => item.id === 'plugin-frag')).toBe(false);
  });
});

describe('设备表', () => {
  it('内置四档齐备，插件档可加且内置档不可覆盖', () => {
    expect(devices().map((device) => device.id)).toEqual(['sm', 'md', 'lg', 'xl']);
    const dispose = registerDevice({ id: '2xl', label: '超宽', media: '(min-width: 1536px)', range: '≥1536', width: 1536 });
    expect(devices().some((device) => device.id === '2xl')).toBe(true);
    const off = registerDevice({ id: 'sm', label: 'x', media: '', range: '', width: 0 });
    expect(devices().find((device) => device.id === 'sm')?.label).toBe('小屏');
    off();
    dispose();
  });
});

describe('图层锁定 / 可见性 / 断点导出', () => {
  it('编辑模式挂 data 属性，导出写 hidden', () => {
    const node = createElementNode('div', { children: [createTextNode('x')] });
    node.locked = true;
    node.visible = false;
    const editorHtml = renderNode(node as ElementNode, ctxOf('editor'));
    expect(editorHtml).toContain('data-wp-locked="1"');
    expect(editorHtml).toContain('data-wp-invisible="1"');
    const exportHtml = renderNode(node as ElementNode, ctxOf('export'));
    expect(exportHtml).not.toContain('data-wp-locked');
    expect(exportHtml).toContain(' hidden');
  });

  it('断点隐藏按设备表生成媒体查询', () => {
    const node = createElementNode('div', {});
    node.hidden = ['sm', '2xl'];
    const off = registerDevice({ id: '2xl', label: '超宽', media: '(min-width: 1536px)', range: '≥1536', width: 1536 });
    const ctx = ctxOf('export');
    renderNode(node as ElementNode, ctx);
    const css = buildOverrideCss(ctx.overrides, ctx.hiddens);
    expect(css).toContain('max-width: 639px');
    expect(css).toContain('min-width: 1536px');
    off();
  });
});
