/**
 * 编辑器服务的 DI 令牌与状态树定义（核心层）。
 *
 * 把「有哪些可注入依赖」「状态树长什么样」集中到一个无 DOM 模块，
 * app.ts 只负责在构造时用真实实例注册令牌，插件 / 测试可用同一套令牌 override。
 */

import { createToken, type Token } from './container';
import { mergeReducer, Store } from './store';
import type { EventBus } from './events';
import type { EditorEventMap } from '../app';
import type { I18n } from './i18n';
import type { Project } from '../model/types';
import type { ProjectStore } from '../storage/projectStore';

/** 编辑器状态树（UI 状态的单一归宿；project 本体仍以 this.project 为准，先做镜像） */
export interface EditorState {
  selectedId: string | null;
  revealedId: string | null;
  selectedPageId: string;
  inspectorTab: string;
  activePanel: string | null;
  viewportId: string;
  runtimeMode: string;
  scheme: 'light' | 'dark';
}

/** 服务令牌集合；每个编辑器实例一套，令牌本身是模块级常量（只作 nominal key） */
export const TOKENS = {
  events: createToken<EventBus<EditorEventMap>>('editor.events'),
  i18n: createToken<I18n>('editor.i18n'),
  store: createToken<ProjectStore<Project>>('editor.projectStore'),
  state: createToken<Store<EditorState>>('editor.state')
} as const;

export type EditorToken = Token<unknown>;

/** 建立初始状态树 */
export function initialEditorState(project: Project): EditorState {
  return {
    selectedId: null,
    revealedId: null,
    selectedPageId: project.pages[0]?.id ?? '',
    inspectorTab: 'element',
    activePanel: null,
    viewportId: 'auto',
    runtimeMode: 'normal',
    scheme: 'light'
  };
}

/** 创建状态 store（per-instance） */
export function createEditorStore(project: Project): Store<EditorState> {
  return new Store(initialEditorState(project), mergeReducer);
}

/**
 * 一次性装配服务：建 store → 注册令牌 → 挂状态镜像 teardown 到容器。
 * app.ts 构造里只调这一行，容器化增量不占编排层行数。
 */
export function bootstrapServices(
  container: import('./container').Container,
  project: Project,
  get: CoreServiceGetters
): void {
  const state = createEditorStore(project);
  container.register(TOKENS.events, () => get.events() as never);
  container.register(TOKENS.i18n, () => get.i18n());
  container.register(TOKENS.state, () => state);
  container.register(TOKENS.store, () => get.projectStore());
  for (const off of mirrorEventsToState(get.events(), state)) container.onDispose(off);
}

/** 注册核心令牌所需的 getter（延迟取值，避免构造顺序耦合） */
export interface CoreServiceGetters {
  events(): MirrorEvents;
  i18n(): I18n;
  projectStore(): ProjectStore<Project>;
}

/** 镜像订阅所需的最小事件端口（避免 editorServices 反向依赖 app.ts 的事件类型） */
export interface MirrorEvents {
  on(event: string, handler: (...args: unknown[]) => void): () => void;
}

/**
 * 把现有事件单向镜像进 store（绞杀者模式：事件仍是数据源，store 是规范读取面）。
 * 返回 teardown 函数数组，由调用方登记到容器 dispose 链。
 */
export function mirrorEventsToState(events: MirrorEvents, state: Store<EditorState>): Array<() => void> {
  return [
    events.on('editor:select', (arg) => {
      const id = (arg as { id?: string | null } | undefined)?.id ?? null;
      if (id !== state.getState().selectedId) state.dispatch({ type: 'patch', payload: { selectedId: id } });
    }),
    events.on('editor:page-selected', (arg) => {
      const pageId = (arg as { pageId?: string } | undefined)?.pageId;
      if (pageId) state.dispatch({ type: 'patch', payload: { selectedPageId: pageId } });
    }),
    events.on('editor:runtime-mode', (mode) => {
      state.dispatch({ type: 'patch', payload: { runtimeMode: mode } });
    })
  ];
}
