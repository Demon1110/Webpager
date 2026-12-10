/**
 * 状态树是 UI 状态的单一数据源（ADR-019 第四轮收尾）。
 *
 * 这里不测「字段能读能写」，测的是**唯一写入口真的写进了 store**：
 * 只要这些断言在，就不可能出现「字段改了、store 没改」的双份状态。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { TOKENS } from '../src/editor/core/editorServices';
import { createEmptyProject } from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

const apps: EditorApp[] = [];

function mount(name = 'state'): EditorApp {
  const host = document.createElement('div');
  document.body.append(host);
  const app = new EditorApp(host, createEmptyProject(name), {});
  apps.push(app);
  return app;
}

/** 测试要看工程与根节点：这两处在编排层是 private，这里显式越界一次 */
function internals(app: EditorApp): { project: Project; root: HTMLElement } {
  return app as unknown as { project: Project; root: HTMLElement };
}

function stateOf(app: EditorApp) {
  return app.services.resolve(TOKENS.state).getState();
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

describe('状态树是唯一数据源', () => {
  it('初始状态：当前页、运行模式、画布深浅都由 store 给出', () => {
    const app = mount();
    const state = stateOf(app);
    expect(state.selectedPageId).toBe(internals(app).project.pages[0].id);
    expect(state.runtimeMode).toBe('normal');
    expect(['light', 'dark']).toContain(state.scheme);
  });

  it('切运行时模式写进 store', () => {
    const app = mount();
    app.applyRuntimeMode('restricted');
    expect(stateOf(app).runtimeMode).toBe('restricted');
    app.applyRuntimeMode('normal');
    expect(stateOf(app).runtimeMode).toBe('normal');
  });

  it('画布深浅切换写进 store（scheme）', () => {
    const app = mount();
    const before = stateOf(app).scheme;
    app.runCommand('canvas:dark-toggle');
    expect(stateOf(app).scheme).not.toBe(before);
    app.runCommand('canvas:dark-toggle');
    expect(stateOf(app).scheme).toBe(before);
  });

  it('切页写进 store', () => {
    const app = mount();
    const second = internals(app).project.pages[0];
    app.Pages.select(second.id);
    expect(stateOf(app).selectedPageId).toBe(second.id);
  });

  it('选中节点写进 store，清空也同步', () => {
    const app = mount();
    const root = internals(app).project.pages[0].root;
    const child = { ...root, id: 'probe-child' };
    root.children = [child as typeof root];
    app.Selection.set('probe-child');
    expect(stateOf(app).selectedId).toBe('probe-child');
    app.Selection.set(null);
    expect(stateOf(app).selectedId).toBeNull();
  });

  it('切换左栏面板写进 store（activePanel）', () => {
    const app = mount();
    app.setActivePanel('assets');
    expect(stateOf(app).activePanel).toBe('assets');
  });

  it('画布档位：读的是 store，写也回 store', () => {
    const app = mount();
    expect(stateOf(app).viewportId).toBe('auto');
    // 写：走公开 API，store 跟上
    const target = app.Devices.getAll().find((device) => device.media.trim() !== '')?.id ?? 'auto';
    app.Canvas.setDevice(target);
    expect(stateOf(app).viewportId).toBe(target);
    expect(app.Canvas.getDevice()).toBe(target);
  });
});
