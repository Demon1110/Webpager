/**
 * lib 分发层 + 设计模式补齐的守门测试。
 *
 * 覆盖三件事：
 * 1. `createEditor()` 的工厂语义（选择器 / JSON / 模式 / 销毁 / 代理降级）；
 * 2. 只读模式真的拦住写入口（不是靠 CSS）；
 * 3. 新增的模式模块各自行为正确（迭代器顺序与插槽、工厂保字段、装饰器、代理、状态机）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decorate, decorateAll, guarded, once } from '../src/editor/core/decorators';
import { guardEditor, readonlyView } from '../src/editor/core/editorProxy';
import { ModeMachine } from '../src/editor/core/mode';
import { NodeFactory, nodeFactory } from '../src/editor/model/nodeFactory';
import { createEmptyProject } from '../src/editor/model/project';
import { ancestorsOf, collectNodes, countNodes, walkElements } from '../src/editor/model/treeIterator';
import type { ElementNode } from '../src/editor/model/types';
import { createEditor, type EditorInstance } from '../src/lib/index';

const instances: EditorInstance[] = [];

function mount(project?: ReturnType<typeof createEmptyProject>, options: Parameters<typeof createEditor>[1] = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const instance = createEditor(host, { project, ...options });
  instances.push(instance);
  return { instance, host };
}

afterEach(() => {
  for (const instance of instances.splice(0)) {
    try {
      instance.dispose();
    } catch {
      // 已销毁
    }
  }
  document.body.innerHTML = '';
});

describe('createEditor 工厂入口', () => {
  it('支持元素与选择器两种挂载点，返回完整 API', async () => {
    const { instance, host } = mount(undefined, { injectStyles: true });
    host.id = 'wp-lib-target';
    await instance.ready;
    expect(instance.app.Nodes.root().kind).toBe('element');
    expect(host.classList.contains('wp-app') || host.querySelector('.wp-app')).toBeTruthy();

    const second = createEditor('#wp-lib-target', {});
    instances.push(second);
    expect(second.editor).toBeTruthy();
  });

  it('找不到挂载点直接报错，不返回半个实例', () => {
    expect(() => createEditor('#not-exists')).toThrow(/找不到挂载点/);
  });

  it('接受 .wp.json 文本，坏 JSON / 缺 pages 都给出可读错误', () => {
    const json = JSON.stringify(createEmptyProject('来自JSON'));
    const { instance } = mount(undefined, { project: json });
    expect(instance.app.getState().projectName).toBe('来自JSON');
    expect(() => createEditor(document.createElement('div'), { project: '{oops' })).toThrow(/JSON 解析失败/);
    expect(() => createEditor(document.createElement('div'), { project: '{"a":1}' })).toThrow(/缺少 pages/);
  });

  it('destroy 后 DOM 与浮层容器一并清理', async () => {
    const { instance, host } = mount();
    await instance.ready;
    instance.dispose();
    expect(host.innerHTML).toBe('');
    expect(document.querySelector('.wp-portal')).toBeNull();
    expect(instance.mode.mode).toBe('destroyed');
    // 二次 dispose 幂等
    expect(() => instance.dispose()).not.toThrow();
  });

  it('代理实例在销毁后调用 API 只告警不抛错', async () => {
    const { instance } = mount();
    await instance.ready;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    instance.dispose();
    expect(() => instance.editor.Nodes.getAll()).not.toThrow();
    expect(instance.editor.Nodes.getAll()).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('样式注入幂等：多个实例共享一份 <style>，最后一个销毁才移除', async () => {
    const a = mount(undefined, { injectStyles: true });
    const b = mount(undefined, { injectStyles: true });
    await a.instance.ready;
    await b.instance.ready;
    expect(document.querySelectorAll('#webpager-styles')).toHaveLength(1);
    a.instance.dispose();
    expect(document.querySelector('#webpager-styles')).toBeTruthy();
    b.instance.dispose();
    expect(document.querySelector('#webpager-styles')).toBeNull();
  });
});

describe('只读模式下写入口真的被拦住', () => {
  it('readonly 下 API 调用不改变工程，撤销栈也不长', async () => {
    const { instance } = mount(undefined, { mode: 'readonly' });
    await instance.ready;
    const before = instance.app.Nodes.getAll().length;

    instance.app.Nodes.add('div');
    instance.app.Styles.set({ selector: '.x', decls: { color: 'red' } });

    expect(instance.app.Nodes.getAll()).toHaveLength(before);
    expect(instance.app.getState().canUndo).toBe(false);
  });

  it('切回 edit 后写入恢复，切换事件按序广播', async () => {
    const { instance } = mount(undefined, { mode: 'readonly' });
    await instance.ready;
    const seen: string[] = [];
    instance.mode.onChange((event) => seen.push(`${event.from}->${event.to}`));

    expect(instance.setMode('edit')).toBe(true);
    instance.app.Nodes.add('div');
    expect(instance.app.getState().canUndo).toBe(true);
    // readonly → destroyed 之外的非法迁移会被拒绝
    expect(instance.setMode('destroyed')).toBe(false);
    expect(seen).toEqual(['readonly->edit']);
  });
});

describe('状态机（State）', () => {
  it('三态互转，destroyed 不可回', () => {
    const machine = new ModeMachine();
    expect(machine.canWrite()).toBe(true);
    expect(machine.set('preview')).toBe(true);
    expect(machine.canWrite()).toBe(false);
    expect(machine.set('readonly')).toBe(true);
    expect(machine.set('edit')).toBe(true);
    machine.markDestroyed();
    expect(machine.mode).toBe('destroyed');
    expect(machine.set('edit')).toBe(false);
    expect(() => machine.assertWritable('insert')).toThrow(/readonly|destroyed/);
  });
});

describe('迭代器（Iterator）', () => {
  const tree: ElementNode = nodeFactory.createElement('div', {
    classList: ['root'],
    children: [
      nodeFactory.createElement('p', { text: 'hi' }),
      nodeFactory.createElement('section', { slots: { main: [nodeFactory.createElement('span', { classList: ['in-slot'] })] } })
    ]
  });

  it('先序：父在子前，且默认进入插槽子树', () => {
    const tags = [...walkElements(tree)].map((node) => node.tag);
    expect(tags).toEqual(['div', 'p', 'section', 'span']);
  });

  it('后序：子先于父', () => {
    const tags = [...walkElements(tree, { order: 'post' })].map((node) => node.tag);
    expect(tags).toEqual(['p', 'span', 'section', 'div']);
  });

  it('可以关掉插槽 / 限深度 / 只收元素', () => {
    expect([...walkElements(tree, { includeSlots: false })].map((n) => n.tag)).toEqual(['div', 'p', 'section']);
    expect([...walkElements(tree, { maxDepth: 1 })].map((n) => n.tag)).toEqual(['div', 'p', 'section']);
    expect(collectNodes(tree)).toHaveLength(5); // 4 元素 + 1 文本
    expect(countNodes(tree)).toBe(5);
  });

  it('ancestorsOf 给出从根到目标的链', () => {
    const slotSpan = [...walkElements(tree)].find((node) => node.tag === 'span')!;
    expect(ancestorsOf(tree, slotSpan.id).map((node) => node.tag)).toEqual(['div', 'section']);
  });
});

describe('工厂（Factory）', () => {
  it('保留图层名 / 锁定 / 可见，不会像老 add() 那样丢字段', () => {
    const node = nodeFactory.createElement('div', { name: '英雄区', locked: true, visible: false });
    expect(node.name).toBe('英雄区');
    expect(node.locked).toBe(true);
    expect(node.visible).toBe(false);
    expect(node.id).toMatch(/^n_/);
  });

  it('按标签注册 creator，可被注销', () => {
    const factory = new NodeFactory();
    const off = factory.register('form', (_spec, f) => {
      const node = f.createBase('form');
      node.attrs = { ...node.attrs, 'data-wp-form': '1' };
      return node;
    });
    expect(factory.createElement('form').attrs['data-wp-form']).toBe('1');
    off();
    expect(factory.createElement('form').attrs['data-wp-form']).toBeUndefined();
  });

  it('create() 按 kind 分派，text 便捷项生成文本子节点', () => {
    const text = nodeFactory.create({ kind: 'text', text: '标题' });
    expect(text.kind).toBe('text');
    const card = nodeFactory.create({ tag: 'article', text: '正文' }) as ElementNode;
    expect(card.children?.[0]).toMatchObject({ kind: 'text', text: '正文' });
    expect((nodeFactory.create({ kind: 'page' }) as ElementNode).classList).toContain('wp-page');
  });

  it('Nodes.add 走工厂：新节点字段完整', async () => {
    const { instance } = mount();
    await instance.ready;
    const added = instance.app.Nodes.add('div', undefined, undefined, undefined, { classList: ['x'], name: '块' }) as ElementNode;
    expect(added.classList).toEqual(['x']);
    expect(added.name).toBe('块');
    expect(added.fragment).toBeNull();
  });
});

describe('装饰器（Decorator）', () => {
  it('decorate 包装实例方法并可还原', () => {
    const target = { add(a: number, b: number) { return a + b; } };
    const calls: string[] = [];
    const restore = decorate(target, 'add', (next, name) => (...args: unknown[]) => {
      calls.push(`${name}:${args.length}`);
      return next(...args);
    });
    expect(target.add(1, 2)).toBe(3);
    expect(calls).toEqual(['add:2']);
    restore();
    expect(target.add(2, 3)).toBe(5);
    expect(calls).toHaveLength(1);
  });

  it('guarded 守卫拦截并回调，不抛错', () => {
    let allowed = false;
    const blocked: string[] = [];
    const target = { insert() { return 'ok'; } };
    decorateAll(target, ['insert'], guarded(() => allowed, (name) => blocked.push(name)));
    expect(target.insert()).toBeUndefined();
    expect(blocked).toEqual(['insert']);
    allowed = true;
    expect(target.insert()).toBe('ok');
  });

  it('once 只执行一次', () => {
    let count = 0;
    const init = once(() => {
      count += 1;
      return count;
    });
    expect(init()).toBe(1);
    expect(init()).toBe(1);
    expect(count).toBe(1);
  });
});

describe('代理（Proxy）', () => {
  it('存活判断为假时方法调用降级为 undefined', () => {
    let alive = true;
    const target = { value: 1, read() { return this.value; } };
    const proxied = guardEditor(target, { isAlive: () => alive, onBlocked: () => undefined });
    expect(proxied.read()).toBe(1);
    alive = false;
    expect(proxied.read()).toBeUndefined();
  });

  it('只读视图拒绝写属性', () => {
    const proxied = readonlyView({ a: 1 });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    (proxied as { a: number }).a = 2;
    expect(proxied.a).toBe(1);
    warn.mockRestore();
  });
});