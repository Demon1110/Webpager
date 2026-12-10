/**
 * DI 容器 + 全局 store 在 EditorApp 中的接入验收（ADR-019 绞杀者模式）。
 * 重点：per-instance 隔离、事件镜像同步、销毁清理。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { TOKENS } from '../src/editor/core/editorServices';
import { createEmptyProject } from '../src/editor/model/project';

const apps: EditorApp[] = [];

function mount(name: string): EditorApp {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject(name), {});
  apps.push(app);
  return app;
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 已销毁
    }
  }
  document.body.innerHTML = '';
});

describe('编辑器服务接入', () => {
  it('容器能解析核心服务（events/i18n/state/store）', () => {
    const app = mount('svc');
    expect(app.services.resolve(TOKENS.events)).toBe(app.events);
    expect(app.services.resolve(TOKENS.i18n)).toBe(app.i18n);
    expect(app.services.resolve(TOKENS.state)).toBeTruthy();
    expect(app.services.resolve(TOKENS.store)).toBeTruthy();
  });

  it('多实例容器与 state 互不共享', () => {
    const a = mount('A');
    const b = mount('B');
    const sa = a.services.resolve(TOKENS.state);
    const sb = b.services.resolve(TOKENS.state);
    expect(sa).not.toBe(sb);
    sa.dispatch({ type: 'patch', payload: { inspectorTab: 'style' } });
    expect(sb.getState().inspectorTab).toBe('element');
  });

  it('editor:select 事件镜像进 store', async () => {
    const app = mount('mirror');
    const state = app.services.resolve(TOKENS.state);
    app.events.emit('editor:select', { id: 'n1', previous: null, tag: 'div' });
    await Promise.resolve();
    expect(state.getState().selectedId).toBe('n1');
  });

  it('editor:page-selected 事件镜像进 store', async () => {
    const app = mount('page');
    const state = app.services.resolve(TOKENS.state);
    app.events.emit('editor:page-selected', { pageId: 'p2', previous: 'p1' });
    await Promise.resolve();
    expect(state.getState().selectedPageId).toBe('p2');
  });

  it('editor:runtime-mode 事件镜像进 store', async () => {
    const app = mount('mode');
    const state = app.services.resolve(TOKENS.state);
    app.events.emit('editor:runtime-mode', 'restricted');
    await Promise.resolve();
    expect(state.getState().runtimeMode).toBe('restricted');
  });

  it('销毁后容器不可再解析', () => {
    const app = mount('dispose');
    const services = app.services;
    app.destroy();
    expect(() => services.resolve(TOKENS.state)).toThrow();
  });

  it('销毁后事件不再镜像进 store', () => {
    const app = mount('after-dispose');
    const state = app.services.resolve(TOKENS.state);
    const before = state.getState().selectedId;
    app.destroy();
    app.events.emit('editor:select', { id: 'n9', previous: null, tag: 'div' });
    expect(state.getState().selectedId).toBe(before);
  });
});
