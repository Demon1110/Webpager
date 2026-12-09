/**
 * 对外工厂（工厂方法 + 门面）：`createEditor()` 是 lib 用户唯一该记住的入口。
 *
 * 与 `mountEditor()` 的分工：
 * - `mountEditor(root, project, config)` 是应用内部的裸构造，永远返回 `EditorApp`；
 * - `createEditor(target, options)` 是给外部用的：接受选择器 / 元素 / JSON / 运行模式，
 *   自动注入样式、包一层代理、把生命周期收口成 `dispose()`。
 *
 * 之所以单独一层而不是给 `EditorApp` 加参数：宿主的集成需求（只读、样式、销毁、
 * 事件收口）是**分发层**的关注点，塞进内核会让内核知道「有人在嵌入我」。
 */
import { EditorApp, mountEditor, type EditorEventMap } from '../editor/app';
import type { EditorConfig } from '../editor/core/config';
import { guardEditor } from '../editor/core/editorProxy';
import { ModeMachine, type EditorMode } from '../editor/core/mode';
import type { Project } from '../editor/model/types';
import { injectEditorStyles, removeEditorStyles } from './styles';
import { assertSupported } from './support';

/** 可选初始模式：`destroyed` 只能由 dispose 产生，构造时不允许传 */
export type InitialMode = Exclude<EditorMode, 'destroyed'>;

export interface CreateEditorOptions extends Omit<EditorConfig<EditorApp>, 'mode'> {
  /** 初始工程：对象或 `.wp.json` 文本 */
  project?: Project | string;
  /** 初始运行模式（与 `EditorConfig.mode` 同义，这里放宽类型便于文档说明） */
  mode?: InitialMode;
  /** 自动注入编辑器样式（默认 `false`，请显式选择 import CSS 或注入） */
  injectStyles?: boolean;
  /** 给外部用的代理实例：销毁后调用降级为警告而不是抛错（默认 `true`） */
  guardApi?: boolean;
}

export interface EditorInstance {
  /** 完整 API（等同 `mountEditor()` 的返回值） */
  readonly app: EditorApp;
  /** 推荐对外使用的代理：销毁后调用不再抛错 */
  readonly editor: EditorApp;
  /** 运行模式状态机：`set('readonly')` 即可整体转只读 */
  readonly mode: ModeMachine;
  /** 等首屏与存档恢复完成 */
  readonly ready: Promise<void>;
  /** 切换模式并返回是否成功 */
  setMode(mode: EditorMode, reason?: string): boolean;
  on<K extends keyof EditorEventMap & string>(event: K, handler: (...args: EditorEventMap[K]) => void): () => void;
  /** 销毁并清空 DOM（样式按引用计数回收） */
  dispose(): void;
}

/** 注入样式的引用计数：多个实例共享一份 `<style>`，最后一个销毁时才移除 */
let styleRefs = 0;

function resolveTarget(target: string | HTMLElement): HTMLElement {
  if (typeof target === 'string') {
    const found = document.querySelector<HTMLElement>(target);
    if (!found) throw new Error(`createEditor: 找不到挂载点 ${target}`);
    return found;
  }
  if (!target || target.nodeType !== 1) throw new Error('createEditor: 挂载点必须是元素或选择器');
  return target;
}

function resolveProject(input: Project | string | undefined): Project | undefined {
  if (input === undefined) return undefined;
  if (typeof input !== 'string') return input;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch (error) {
    throw new Error(`createEditor: 工程 JSON 解析失败（${(error as Error).message}）`);
  }
  const candidate = parsed as Partial<Project>;
  if (!candidate || !Array.isArray(candidate.pages) || candidate.pages.length === 0) {
    throw new Error('createEditor: 工程数据缺少 pages');
  }
  return candidate as Project;
}

/**
 * 建一个编辑器实例。
 *
 * ```ts
 * const instance = createEditor('#app', {
 *   project: savedJson,
 *   locale: 'zh-CN',
 *   injectStyles: true,
 *   plugins: [myPlugin]
 * });
 * await instance.ready;
 * instance.setMode('readonly');
 * instance.on('editor:change', ({ patches }) => console.log(patches.length));
 * // 卸载
 * instance.dispose();
 * ```
 */
export function createEditor(target: string | HTMLElement, options: CreateEditorOptions = {}): EditorInstance {
  // SSR / 老浏览器在这里给一条能照做的错误，而不是等到 `document.querySelector` 崩
  assertSupported();
  const host = resolveTarget(target);
  const { project, mode, injectStyles = false, guardApi = true, ...rest } = options;
  const initialMode: InitialMode = mode ?? 'edit';

  if (injectStyles) {
    injectEditorStyles(host.ownerDocument ?? document);
    styleRefs += 1;
  }

  const app = mountEditor(host, resolveProject(project) ?? undefined, { ...rest, mode: initialMode });

  // 模式与内核共用同一个实例：外部 `setMode` 与内核 `editor.mode` 是同一份状态
  const machine = app.mode ?? new ModeMachine(initialMode);
  const editor = guardApi ? guardEditor(app, { isAlive: () => !app.lifecycle.is('destroyed') }) : app;

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    machine.markDestroyed();
    app.destroy();
    if (injectStyles) {
      styleRefs = Math.max(0, styleRefs - 1);
      if (styleRefs === 0) removeEditorStyles(host.ownerDocument ?? document);
    }
  };

  return {
    app,
    editor,
    mode: machine,
    ready: app.ready,
    setMode: (next, reason) => machine.set(next, reason),
    on: (event, handler) => app.events.on(event, handler),
    dispose
  };
}