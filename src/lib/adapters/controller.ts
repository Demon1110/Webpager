/**
 * 框架无关的控制器（适配器模式的中间层）。
 *
 * React / Vue / Custom Element 三个适配器都需要同一套动作：
 * 「把编辑器挂到一个元素上」「切模式」「订阅事件」「卸载」。
 * 与其在三处各写一遍生命周期，不如先做一个不依赖任何框架的对象，
 * 适配器只负责把它接到各自的 hooks 上——一共二十来行，改起来也只看一处。
 */
import type { EditorEventMap } from '../../editor/app';
import type { EditorMode } from '../../editor/core/mode';
import { createEditor, type CreateEditorOptions, type EditorInstance } from '../createEditor';

export interface EditorControllerOptions extends CreateEditorOptions {
  /** 初始模式（detach 后再 attach 时会恢复到这里记着的模式） */
  mode?: Exclude<EditorMode, 'destroyed'>;
}

export interface EditorController {
  /** 当前实例；未 attach 时为 `null` */
  readonly instance: EditorInstance | null;
  /** 挂载到元素上（幂等：同一元素重复 attach 不会重建） */
  attach(target: HTMLElement): EditorInstance;
  /** 卸载并销毁；之后再 attach 会新建一个实例 */
  detach(): void;
  /** 切模式（未 attach 时只记下来，attach 后生效） */
  setMode(mode: Exclude<EditorMode, 'destroyed'>): void;
  /** 当前模式；未 attach 时返回记着的模式 */
  readonly mode: EditorMode;
  /** 订阅编辑器事件，返回退订函数 */
  on<K extends keyof EditorEventMap & string>(event: K, handler: (...args: EditorEventMap[K]) => void): () => void;
  /** 等实例就绪（未 attach 时立即 resolve） */
  ready(): Promise<void>;
}

export function createEditorController(options: EditorControllerOptions = {}): EditorController {
  let instance: EditorInstance | null = null;
  let host: HTMLElement | null = null;
  let pendingMode: EditorMode = options.mode ?? 'edit';
  const listeners: Array<() => void> = [];

  const attach = (target: HTMLElement): EditorInstance => {
    if (instance && host === target) return instance;
    if (instance) detach();
    host = target;
    instance = createEditor(target, { ...options, mode: pendingMode as Exclude<EditorMode, 'destroyed'> });
    pendingMode = instance.mode.mode;
    // 编辑器内部切模式（例如插件调用 `mode.set`）也要同步回来
    listeners.push(instance.mode.onChange(({ to }) => {
      if (to !== 'destroyed') pendingMode = to;
    }));
    return instance;
  };

  const detach = (): void => {
    while (listeners.length) listeners.pop()?.();
    instance?.dispose();
    instance = null;
    host = null;
  };

  return {
    get instance() {
      return instance;
    },
    get mode() {
      return instance?.mode.mode ?? pendingMode;
    },
    attach,
    detach,
    setMode: (next) => {
      pendingMode = next;
      instance?.setMode(next);
    },
    on: (event, handler) => (instance ? instance.on(event, handler) : () => undefined),
    ready: () => instance?.ready ?? Promise.resolve()
  };
}