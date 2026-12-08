import { describe, expect, it, vi } from 'vitest';
import { ChangeCoalescer, type CoalescedChange } from '../src/editor/core/changes';
import { CommandRegistry } from '../src/editor/core/commands';
import { DEFAULT_CHANGE, DEFAULT_FEATURES, DEFAULT_LAYOUT, resolveEditorConfig } from '../src/editor/core/config';
import { EventBus } from '../src/editor/core/events';
import { Lifecycle } from '../src/editor/core/lifecycle';
import { definePlugin, mergeOptions, PluginManager, registerPlugin } from '../src/editor/core/plugins';
import { SlotRegistry, type SlotContext } from '../src/editor/core/slots';

interface FakeEditor {
  log: string[];
}

describe('EventBus', () => {
  it('on 返回取消订阅函数，off 后不再触发', () => {
    const bus = new EventBus<{ ping: [number] }>();
    const seen: number[] = [];
    const dispose = bus.on('ping', (value) => seen.push(value));
    bus.emit('ping', 1);
    dispose();
    bus.emit('ping', 2);
    expect(seen).toEqual([1]);
    expect(bus.count('ping')).toBe(0);
  });

  it('once 只触发一次', () => {
    const bus = new EventBus<{ ping: [] }>();
    let count = 0;
    bus.once('ping', () => {
      count += 1;
    });
    bus.emit('ping');
    bus.emit('ping');
    expect(count).toBe(1);
  });

  it('handler 抛错被隔离，其它 handler 照常执行', () => {
    const bus = new EventBus<{ ping: [] }>();
    const errors: string[] = [];
    bus.onError((info) => errors.push(info.event));
    bus.on('ping', () => {
      throw new Error('boom');
    });
    let reached = false;
    bus.on('ping', () => {
      reached = true;
    });
    bus.emit('ping');
    expect(reached).toBe(true);
    expect(errors).toEqual(['ping']);
  });

  it('onAny 收到事件名与参数', () => {
    const bus = new EventBus<{ ready: [string] }>();
    const log: [string, unknown[]][] = [];
    bus.onAny((event, args) => log.push([event, args]));
    bus.emit('ready', 'now');
    expect(log).toEqual([['ready', ['now']]]);
  });
});

describe('CommandRegistry', () => {
  it('同名命令默认不覆盖（并打告警），override 才替换', () => {
    const registry = new CommandRegistry<FakeEditor>();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(registry.register('a', { run: () => 1 })).toBe(true);
    expect(registry.register('a', { run: () => 2 })).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(registry.run('a', { log: [] }).result).toBe(1);
    expect(registry.register('a', { run: () => 2 }, { override: true })).toBe(true);
    expect(registry.run('a', { log: [] }).result).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1); // override 不告警
    warn.mockRestore();
  });

  it('未注册命令返回 missing，抛错命令被捕获', () => {
    const registry = new CommandRegistry<FakeEditor>();
    const missing = registry.run('nope', { log: [] });
    expect(missing.ok).toBe(false);
    expect(missing.missing).toBe(true);

    registry.register('bad', {
      run: () => {
        throw new Error('cmd failed');
      }
    });
    const failed = registry.run('bad', { log: [] });
    expect(failed.ok).toBe(false);
    expect(failed.error?.message).toBe('cmd failed');
  });

  it('list / stop / clear', () => {
    const registry = new CommandRegistry<FakeEditor>();
    let stopped = false;
    registry.register('a', { label: '动作 A', run: () => undefined, stop: () => (stopped = true) });
    expect(registry.list()).toEqual([{ id: 'a', label: '动作 A' }]);
    expect(registry.stop('a', { log: [] })).toBe(true);
    expect(stopped).toBe(true);
    registry.clear();
    expect(registry.has('a')).toBe(false);
  });
});

describe('Lifecycle', () => {
  it('顺序推进，重复进入返回 false', () => {
    const life = new Lifecycle();
    expect(life.current).toBe('created');
    expect(life.advance('init')).toBe(true);
    expect(life.advance('init')).toBe(false);
    life.advance('beforeLoad');
    life.advance('load');
    life.advance('ready');
    expect(life.history).toEqual(['created', 'init', 'beforeLoad', 'load', 'ready']);
    expect(life.atLeast('load')).toBe(true);
  });

  it('后退与销毁后推进都抛错', () => {
    const life = new Lifecycle();
    life.advance('ready');
    expect(() => life.advance('init')).toThrow(/只能前进/);
    life.advance('destroyed');
    expect(() => life.advance('ready')).toThrow(/已销毁/);
  });

  it('on 在阶段已到达时立即执行一次', () => {
    const life = new Lifecycle();
    const seen: string[] = [];
    life.on('load', () => seen.push('load'));
    life.advance('load');
    expect(seen).toEqual(['load']);
    // 再次注册（已越过 load）也会立即回调
    life.on('load', () => seen.push('late'));
    expect(seen).toEqual(['load', 'late']);
  });
});

describe('PluginManager', () => {
  const makeEditor = (): FakeEditor => ({ log: [] });

  it('按声明顺序 init，并按 requires 前置依赖', async () => {
    const editor = makeEditor();
    const manager = new PluginManager<FakeEditor>(editor);
    const a = definePlugin<FakeEditor>({ id: 'a', init: (e) => void e.log.push('a') });
    const b = definePlugin<FakeEditor>({ id: 'b', requires: ['a'], init: (e) => void e.log.push('b') });
    const records = await manager.activate([b, a]);
    expect(editor.log).toEqual(['a', 'b']);
    expect(records.map((record) => record.id)).toEqual(['a', 'b']);
    expect(records.every((record) => record.status === 'ready')).toBe(true);
  });

  it('未知插件 id 记为 skipped 并上报，不抛错', async () => {
    const errors: string[] = [];
    const manager = new PluginManager<FakeEditor>(makeEditor(), {
      onError: (_error, context) => errors.push(context)
    });
    const records = await manager.activate(['ghost']);
    expect(records[0].status).toBe('skipped');
    expect(records[0].reason).toBe('global-registry-miss');
    expect(errors).toEqual(['plugin:not-found']);
  });

  it('全局注册后可用 id 引用', async () => {
    registerPlugin<FakeEditor>({ id: 'global-demo', init: (e) => void e.log.push('global') });
    const editor = makeEditor();
    const manager = new PluginManager<FakeEditor>(editor);
    await manager.activate(['global-demo']);
    expect(editor.log).toEqual(['global']);
    expect(manager.isActive('global-demo')).toBe(true);
  });

  it('缺少依赖的插件被跳过', async () => {
    const manager = new PluginManager<FakeEditor>(makeEditor());
    const records = await manager.activate([
      definePlugin<FakeEditor>({ id: 'needs', requires: ['absent'], init: () => undefined })
    ]);
    expect(records[0].status).toBe('skipped');
    expect(records[0].reason).toContain('缺少依赖');
  });

  it('init 抛错只影响该插件，后续插件照常激活', async () => {
    const editor = makeEditor();
    const errors: string[] = [];
    const manager = new PluginManager<FakeEditor>(editor, {
      onError: (_error, context) => errors.push(context)
    });
    const records = await manager.activate([
      definePlugin<FakeEditor>({
        id: 'broken',
        init: () => {
          throw new Error('nope');
        }
      }),
      definePlugin<FakeEditor>({ id: 'ok', init: (e) => void e.log.push('ok') })
    ]);
    expect(records.find((record) => record.id === 'broken')?.status).toBe('failed');
    expect(records.find((record) => record.id === 'ok')?.status).toBe('ready');
    expect(editor.log).toEqual(['ok']);
    expect(errors).toEqual(['plugin:broken']);
  });

  it('pluginsOpts 与 defaults 深合并', async () => {
    let captured: Record<string, unknown> = {};
    const manager = new PluginManager<FakeEditor>(makeEditor());
    await manager.activate(
      [
        definePlugin<FakeEditor, { ui: { label: string; size: number }; flag: boolean }>({
          id: 'opts',
          defaults: { ui: { label: '默认', size: 1 }, flag: false },
          init: (_editor, options) => {
            captured = options as unknown as Record<string, unknown>;
          }
        })
      ],
      { opts: { ui: { label: '覆盖' } } }
    );
    expect(captured).toEqual({ ui: { label: '覆盖', size: 1 }, flag: false });
  });

  it('runHook 按激活顺序执行，单个钩子抛错不影响后续', async () => {
    const log: string[] = [];
    const manager = new PluginManager<FakeEditor>(makeEditor(), { onError: () => undefined });
    await manager.activate([
      definePlugin<FakeEditor>({
        id: 'first',
        hooks: {
          ready: () => {
            log.push('first');
            throw new Error('hook failed');
          }
        }
      }),
      definePlugin<FakeEditor>({ id: 'second', hooks: { ready: () => void log.push('second') } })
    ]);
    await manager.runHook('ready');
    expect(log).toEqual(['first', 'second']);
  });

  it('mergeOptions 只深合并普通对象，数组整体替换', () => {
    const merged = mergeOptions({ a: 1, nested: { x: 1, y: 2 }, list: [1, 2] }, { nested: { x: 9 }, list: [3] });
    expect(merged).toEqual({ a: 1, nested: { x: 9, y: 2 }, list: [3] });
  });

  it('loader 懒加载：解包 { default } 与模块命名空间', async () => {
    const editor = makeEditor();
    const manager = new PluginManager<FakeEditor>(editor);
    const records = await manager.activate([
      () => Promise.resolve({ default: definePlugin<FakeEditor>({ id: 'lazy-default', init: (e) => void e.log.push('default') }) }),
      () =>
        Promise.resolve({
          first: definePlugin<FakeEditor>({ id: 'lazy-ns', init: (e) => void e.log.push('ns') }),
          helper: 'not-a-plugin'
        } as Record<string, unknown>)
    ]);
    expect(records.map((record) => record.status)).toEqual(['ready', 'ready']);
    expect(records.map((record) => record.origin)).toEqual(['loader', 'loader']);
    expect(editor.log).toEqual(['default', 'ns']);
  });

  it('loader 抛错 / 返回空时记 skipped，不中断其它插件', async () => {
    const editor = makeEditor();
    const errors: string[] = [];
    const manager = new PluginManager<FakeEditor>(editor, { onError: (_error, context) => errors.push(context) });
    const records = await manager.activate([
      () => Promise.reject(new Error('network')),
      () => Promise.resolve({}),
      definePlugin<FakeEditor>({ id: 'alive', init: (e) => void e.log.push('alive') })
    ]);
    expect(records[0].reason).toBe('loader-failed');
    expect(records[1].reason).toBe('loader-returned-nothing');
    expect(records[2].status).toBe('ready');
    expect(editor.log).toEqual(['alive']);
    expect(errors).toEqual(['plugin:loader', 'plugin:not-found', 'plugin:not-found']);
  });

  it('optionalRequires 缺失只标记，不跳过', async () => {
    const contexts: Array<{ missing: { required: string[]; optional: string[] } }> = [];
    const editor = makeEditor();
    const manager = new PluginManager<FakeEditor>(editor);
    const records = await manager.activate([
      definePlugin<FakeEditor>({
        id: 'soft',
        optionalRequires: ['ghost'],
        init: (e, _options, ctx) => {
          contexts.push(ctx);
          e.log.push('soft');
        }
      })
    ]);
    expect(records[0].status).toBe('ready');
    expect(records[0].missing?.optional).toEqual(['ghost']);
    expect(contexts[0].missing.optional).toEqual(['ghost']);
    expect(editor.log).toEqual(['soft']);
  });

  it('optionalRequires 存在时排在依赖之后', async () => {
    const editor = makeEditor();
    const manager = new PluginManager<FakeEditor>(editor);
    await manager.activate([
      definePlugin<FakeEditor>({ id: 'needs-notes', optionalRequires: ['notes'], init: (e) => void e.log.push('needs') }),
      definePlugin<FakeEditor>({ id: 'notes', init: (e) => void e.log.push('notes') })
    ]);
    expect(editor.log).toEqual(['notes', 'needs']);
  });

  it('激活结果写入持久化快照，可读到历史', async () => {
    const key = `wp-test-${Math.random().toString(36).slice(2)}`;
    const manager = new PluginManager<FakeEditor>(makeEditor(), { persistence: { key, maxRuns: 2 } });
    await manager.activate([definePlugin<FakeEditor>({ id: 'persisted', name: '持久化' })]);
    const history = manager.history();
    expect(history.version).toBe(1);
    expect(history.runs[0].records[0].id).toBe('persisted');
    expect(history.runs[0].records[0].status).toBe('ready');
    expect(typeof history.runs[0].records[0].durationMs).toBe('number');

    // 第二次激活追加一条 run，最多保留 maxRuns
    await manager.activate([definePlugin<FakeEditor>({ id: 'second-run' })]);
    const again = manager.history();
    expect(again.runs.length).toBe(2);
    expect(again.runs[0].records.map((record) => record.id)).toContain('second-run');
    expect(again.runs[1].records[0].id).toBe('persisted');
  });

  it('persistence: false 关闭持久化', async () => {
    const key = `wp-test-off-${Math.random().toString(36).slice(2)}`;
    const manager = new PluginManager<FakeEditor>(makeEditor(), { persistence: false });
    await manager.activate([definePlugin<FakeEditor>({ id: 'no-persist' })]);
    expect(manager.history().runs).toEqual([]);
    expect(window.localStorage.getItem(key)).toBeNull();
  });
});

describe('SlotRegistry', () => {
  const editor = { name: 'E' };
  const ctx = (slot: string): SlotContext<typeof editor> => ({ editor, slot, selectedId: null, pageId: 'p1', tab: 'page' });

  it('按 order 排序并拼出 HTML', () => {
    const slots = new SlotRegistry<typeof editor>();
    slots.register({ id: 'b', slot: 'header', order: 20, button: { label: 'B', onClick: () => undefined, buttonClass: 'wp-btn' } });
    slots.register({ id: 'a', slot: 'header', order: 10, button: { label: 'A', onClick: () => undefined, buttonClass: 'wp-btn' } });
    const html = slots.html('header', ctx('header'));
    expect(html.indexOf('>A<')).toBeLessThan(html.indexOf('>B<'));
    expect(html).toContain('class="wp-btn"');
    expect(html).toContain('data-slot-item="a"');
  });

  it('同 id 覆盖旧项，移除函数只删自己那一版', () => {
    const slots = new SlotRegistry<typeof editor>();
    const removeFirst = slots.register({ id: 'x', slot: 'rail-group', render: () => '<p>first</p>' });
    slots.register({ id: 'x', slot: 'rail-group', render: () => '<p>second</p>' });
    expect(slots.list('rail-group')).toHaveLength(1);
    removeFirst(); // 已被覆盖，不应把新的删掉
    expect(slots.list('rail-group')).toHaveLength(1);
    expect(slots.html('rail-group', ctx('rail-group'))).toContain('second');
  });

  it('render 返回空串的项不占位', () => {
    const slots = new SlotRegistry<typeof editor>();
    slots.register({ id: 'empty', slot: 'float-bar', render: () => '' });
    expect(slots.html('float-bar', ctx('float-bar'))).toBe('');
  });

  it('mount 绑定 button 点击并支持清理', () => {
    const slots = new SlotRegistry<typeof editor>();
    const clicks: string[] = [];
    slots.register({ id: 'btn', slot: 'header', button: { label: '点我', onClick: (_e, c) => clicks.push(c.slot) } });
    const container = document.createElement('div');
    container.innerHTML = slots.html('header', ctx('header'));
    const offMount = slots.mount('header', container, ctx('header'));
    container.querySelector('button')!.click();
    expect(clicks).toEqual(['header']);
    offMount();
    container.querySelector('button')!.click();
    expect(clicks).toEqual(['header']);
  });

  it('tabItems 只返回带 tab 的项；自定义 mount 抛错被隔离', () => {
    const slots = new SlotRegistry<typeof editor>();
    slots.register({ id: 'tab', slot: 'inspector-tab', tab: { label: '结构', body: () => '<p>x</p>' } });
    slots.register({ id: 'plain', slot: 'inspector-tab', render: () => '<p>y</p>' });
    expect(slots.tabItems().map((item) => item.id)).toEqual(['tab']);

    const bad = new SlotRegistry<typeof editor>();
    bad.register({
      id: 'boom',
      slot: 'inspector-tab',
      render: () => '<p>z</p>',
      mount: () => {
        throw new Error('mount failed');
      }
    });
    const container = document.createElement('div');
    container.innerHTML = bad.html('inspector-tab', ctx('inspector-tab'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => bad.mount('inspector-tab', container, ctx('inspector-tab'))).not.toThrow();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('update 就地刷新已挂载项，不重建 DOM', () => {
    const slots = new SlotRegistry<typeof editor>();
    let counter = 0;
    slots.register({
      id: 'live',
      slot: 'header',
      render: () => '<button type="button">计数</button>',
      update: (host) => {
        counter += 1;
        const button = host.querySelector('button');
        if (button) button.textContent = `计数 ${counter}`;
      }
    });
    const container = document.createElement('div');
    container.innerHTML = slots.html('header', ctx('header'));
    const node = container.querySelector('button');
    slots.update('header', container, ctx('header'));
    expect(container.querySelector('button')).toBe(node); // 同一个元素，没有重建
    expect(node!.textContent).toBe('计数 1');
    slots.update('header', container, ctx('header'));
    expect(node!.textContent).toBe('计数 2');
  });

  it('update 只回调声明了 update 的项，抛错被隔离', () => {
    const slots = new SlotRegistry<typeof editor>();
    const touched: string[] = [];
    slots.register({ id: 'no-update', slot: 'float-bar', render: () => '<b>a</b>' });
    slots.register({
      id: 'boom',
      slot: 'float-bar',
      render: () => '<b>b</b>',
      update: () => {
        throw new Error('update failed');
      }
    });
    slots.register({
      id: 'ok',
      slot: 'float-bar',
      render: () => '<b>c</b>',
      update: () => touched.push('ok')
    });
    const container = document.createElement('div');
    container.innerHTML = slots.html('float-bar', ctx('float-bar'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => slots.update('float-bar', container, ctx('float-bar'))).not.toThrow();
    expect(touched).toEqual(['ok']);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('同 id 注册打告警，warning 不影响覆盖行为', () => {
    const slots = new SlotRegistry<typeof editor>();
    slots.register({ id: 'dup', slot: 'header', render: () => '<p>one</p>' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    slots.register({ id: 'dup', slot: 'header', render: () => '<p>two</p>' });
    expect(warn).toHaveBeenCalled();
    expect(slots.html('header', ctx('header'))).toContain('two');
    warn.mockRestore();
  });
});

describe('ChangeCoalescer', () => {
  it('窗口内多次 push 只广播一次，labels 与 count 累加', async () => {
    const seen: CoalescedChange[] = [];
    const coalescer = new ChangeCoalescer((change) => seen.push(change), { coalesceMs: 10, maxWaitMs: 200 });
    coalescer.push({ label: '改边距', pageId: 'p1', patches: 1 });
    coalescer.push({ label: '改圆角', pageId: 'p1', patches: 2 });
    coalescer.push({ label: '改颜色', pageId: 'p1', patches: 1 });
    expect(seen).toHaveLength(0);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ label: '改颜色', pageId: 'p1', patches: 4, count: 3 });
    expect(seen[0].labels).toEqual(['改边距', '改圆角', '改颜色']);
  });

  it('coalesceMs: 0 退化为立即广播', () => {
    const seen: CoalescedChange[] = [];
    const coalescer = new ChangeCoalescer((change) => seen.push(change), { coalesceMs: 0 });
    coalescer.push({ label: '一次', pageId: 'p1', patches: 1 });
    coalescer.push({ label: '两次', pageId: 'p1', patches: 1 });
    expect(seen).toHaveLength(2);
    expect(seen[1].count).toBe(1);
  });

  it('flush 立即发出挂起改动，cancel 丢弃', () => {
    const seen: CoalescedChange[] = [];
    const coalescer = new ChangeCoalescer((change) => seen.push(change), { coalesceMs: 500 });
    coalescer.push({ label: '待发', pageId: 'p1', patches: 1 });
    expect(coalescer.pendingCount).toBe(1);
    coalescer.flush();
    expect(seen).toHaveLength(1);
    expect(coalescer.pendingCount).toBe(0);

    coalescer.push({ label: '丢弃', pageId: 'p1', patches: 1 });
    coalescer.cancel();
    expect(coalescer.pendingCount).toBe(0);
    coalescer.flush();
    expect(seen).toHaveLength(1);
  });

  it('超过 maxWaitMs 先发一次，避免长时间拖拽没有事件', () => {
    vi.useFakeTimers();
    try {
      const seen: CoalescedChange[] = [];
      const coalescer = new ChangeCoalescer((change) => seen.push(change), { coalesceMs: 10, maxWaitMs: 40 });
      // 每 5ms push 一次：间隔小于合并窗口，timer 不停重置，靠 maxWait 兜底发出
      for (let i = 0; i < 20; i += 1) {
        coalescer.push({ label: `c${i}`, pageId: 'p1', patches: 1 });
        vi.advanceTimersByTime(5);
      }
      expect(seen.length).toBeGreaterThan(0);
      expect(seen[0].count).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('resolveEditorConfig', () => {
  it('功能开关与插件配置有默认值，传入项覆盖', () => {
    const empty = resolveEditorConfig();
    expect(empty.plugins).toEqual([]);
    expect(empty.features).toEqual(DEFAULT_FEATURES);
    expect(empty.layout).toEqual(DEFAULT_LAYOUT);
    expect(empty.storage.autoRestore).toBe(true);
    expect(empty.change).toEqual(DEFAULT_CHANGE);
    expect(empty.pluginPersistence).toEqual({});

    const custom = resolveEditorConfig({
      features: { fingerprint: false },
      layout: { resizable: false, rail: { width: 300, min: 200 }, inspector: { max: 500 } },
      storage: { autoRestore: false },
      change: { coalesceMs: 0 },
      pluginPersistence: false
    });
    expect(custom.features.fingerprint).toBe(false);
    expect(custom.features.exportSite).toBe(true);
    expect(custom.layout.resizable).toBe(false);
    expect(custom.layout.rail).toEqual({ width: 300, min: 200, max: DEFAULT_LAYOUT.rail.max });
    expect(custom.layout.inspector).toEqual({
      min: DEFAULT_LAYOUT.inspector.min,
      max: 500
    });
    expect(custom.storage.autoRestore).toBe(false);
    expect(custom.change.coalesceMs).toBe(0);
    expect(custom.change.maxWaitMs).toBe(DEFAULT_CHANGE.maxWaitMs);
    expect(custom.pluginPersistence).toBe(false);
  });
});
