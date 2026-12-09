/**
 * 框架适配层：控制器 + React / Vue / Custom Element 三个薄包装。
 *
 * 这里不测框架自身的渲染语义，只测「接线对不对」：
 * 挂载点拿到实例、mode 变化双向同步、卸载后不留 DOM / 不重复建实例。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '../src/editor/model/project';
import { createEditorController } from '../src/lib/adapters/controller';
import { defineWebpagerElement, WP_EDITOR_TAG } from '../src/lib/adapters/customElement';
import { WebpagerEditor as ReactEditor } from '../src/lib/adapters/react';
import { WebpagerEditor as VueEditor } from '../src/lib/adapters/vue';

const cleanups: Array<() => void> = [];

afterEach(() => {
  for (const fn of cleanups.splice(0)) {
    try {
      fn();
    } catch {
      // 已销毁
    }
  }
  document.body.innerHTML = '';
});

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 轮询等条件成立。React / Vue 的渲染与 `useEffect` 是异步调度的，
 * 固定 `tick(20)` 在慢机器（CI 容器、并行 worker）上会偶发跑不到，见 adapters 的
 * `.wp-app` 断言：div 已渲染（inline height 在了）但副作用还没挂上编辑器。
 */
async function until(check: () => boolean, timeout = 3000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`等待条件超时（${timeout}ms）`);
    await tick(5);
  }
}

describe('框架无关控制器', () => {
  it('attach 建实例、重复 attach 幂等、detach 清 DOM', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const controller = createEditorController({ project: createEmptyProject('ctl'), injectStyles: false });

    const first = controller.attach(host);
    expect(controller.instance).toBe(first);
    expect(host.classList.contains('wp-app')).toBe(true);

    const again = controller.attach(host);
    expect(again).toBe(first);

    controller.detach();
    expect(controller.instance).toBeNull();
    expect(host.classList.contains('wp-app')).toBe(false);
  });

  it('attach 之前的 setMode 会在建实例时生效', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const controller = createEditorController({ project: createEmptyProject('m') });
    cleanups.push(() => controller.detach());

    controller.setMode('readonly');
    expect(controller.mode).toBe('readonly');
    const instance = controller.attach(host);
    expect(instance.mode.mode).toBe('readonly');
    expect(host.querySelector('.wp-css-announcer')?.textContent).toContain('只读');
  });

  it('重新 attach 会恢复上一次的模式', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const controller = createEditorController({ project: createEmptyProject('r') });
    const first = controller.attach(host);
    first.setMode('preview');
    controller.detach();

    const second = controller.attach(host);
    cleanups.push(() => controller.detach());
    expect(second).not.toBe(first);
    expect(second.mode.mode).toBe('preview');
  });
});

describe('Custom Element', () => {
  it('注册幂等，标签可选 mode / height', async () => {
    defineWebpagerElement();
    defineWebpagerElement(); // 再来一次不该抛
    expect(window.customElements.get(WP_EDITOR_TAG)).toBeTruthy();

    const el = document.createElement(WP_EDITOR_TAG) as HTMLElement & { instance: unknown };
    el.setAttribute('mode', 'readonly');
    el.setAttribute('height', '480');
    document.body.append(el);
    await until(() => Boolean(el.instance));

    expect(el.style.height).toBe('480px');
    expect(el.getAttribute('data-wp-mode')).toBe('readonly');
    expect(el.instance).toBeTruthy();
    // 挂载点自己就是 `.wp-app`（EditorApp 构造时给容器加类）
    expect(el.classList.contains('wp-app')).toBe(true);

    el.remove();
    expect(el.instance).toBeNull();
  });

  it('改 mode 属性即时生效，不需要重建', async () => {
    defineWebpagerElement();
    const el = document.createElement(WP_EDITOR_TAG) as HTMLElement & { instance: { mode: { mode: string } } | null };
    document.body.append(el);
    await until(() => Boolean(el.instance));
    expect(el.instance?.mode.mode).toBe('edit');

    el.setAttribute('mode', 'preview');
    expect(el.instance?.mode.mode).toBe('preview');
    el.remove();
  });
});

describe('React 适配器', () => {
  it('渲染容器并挂上编辑器，卸载后清空', async () => {
    const { createRoot } = await import('react-dom/client');
    const { createElement } = await import('react');
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);

    root.render(
      createElement(ReactEditor, {
        project: createEmptyProject('react'),
        height: 520,
        mode: 'readonly'
      })
    );
    await until(() => host.firstElementChild?.classList.contains('wp-app') === true);

    const inner = host.firstElementChild as HTMLElement;
    expect(inner.style.height).toBe('520px');
    // React 渲染出来的那个 div 就是挂载点，EditorApp 会直接在它身上加 `.wp-app`
    expect(inner.classList.contains('wp-app')).toBe(true);
    expect(inner.getAttribute('data-wp-mode')).toBe('readonly');

    root.unmount();
    await until(() => host.childElementCount === 0);
    expect(host.childElementCount).toBe(0);
  });
});

describe('Vue 适配器', () => {
  it('挂载后容器里有编辑器，props.mode 受控', async () => {
    const { createApp, h, reactive } = await import('vue');
    const host = document.createElement('div');
    document.body.append(host);

    const state = reactive({ mode: 'edit' as 'edit' | 'readonly' });
    const app = createApp({
      render: () =>
        h(VueEditor, {
          project: createEmptyProject('vue'),
          height: 300,
          mode: state.mode
        })
    });
    app.mount(host);
    await until(() => Boolean(host.querySelector('.wp-app')));

    const inner = host.querySelector('.wp-app') as HTMLElement;
    expect(inner).toBeTruthy();
    await until(() => inner.getAttribute('data-wp-mode') === 'edit');
    expect(inner.getAttribute('data-wp-mode')).toBe('edit');

    state.mode = 'readonly';
    await until(() => inner.getAttribute('data-wp-mode') === 'readonly');
    expect(inner.getAttribute('data-wp-mode')).toBe('readonly');

    app.unmount();
  });
});