/**
 * 编辑器运行模式（状态模式，无 DOM 依赖）。
 *
 * `core/lifecycle.ts` 管的是**生命周期**（created → ready → destroyed，单向）；
 * 这里管的是**运行模式**，可以来回切，而且决定「能不能写」：
 *
 *   edit ⇄ readonly ⇄ preview        （任意两者之间可切）
 *        ↘        ↘       ↘
 *              destroyed（终态，不可回）
 *
 * 为什么值得单独一个状态机：`restricted`（Tailwind 运行时不可用）目前散在
 * `runtimeProbe` 的布尔字段里，只读需求则完全没有——宿主想做「只读预览」只能
 * 自己盖一层 `pointer-events:none`，API 照样能改数据。模式化之后，
 * 写入口统一问一句 `mode.canWrite()`，宿主换 UI 就行。
 */
export type EditorMode = 'edit' | 'readonly' | 'preview' | 'destroyed';

export interface ModeTransitionEvent {
  from: EditorMode;
  to: EditorMode;
  /** 触发原因，便于宿主区分「用户点按钮」和「生命周期强制」 */
  reason?: string;
}

/**
 * 允许的迁移。`destroyed` 只能由 `markDestroyed()` 进入（销毁是生命周期行为，
 * 不该是宿主随手切的一个模式），因此它不出现在任何一行的目标位。
 */
const TRANSITIONS: Record<EditorMode, EditorMode[]> = {
  edit: ['readonly', 'preview'],
  readonly: ['edit', 'preview'],
  preview: ['edit', 'readonly'],
  destroyed: []
};

const WRITABLE: EditorMode[] = ['edit'];

export class ModeMachine {
  private currentMode: EditorMode;
  private readonly listeners = new Set<(event: ModeTransitionEvent) => void>();

  constructor(initial: EditorMode = 'edit') {
    this.currentMode = initial;
  }

  get mode(): EditorMode {
    return this.currentMode;
  }

  canWrite(): boolean {
    return WRITABLE.includes(this.currentMode);
  }

  canTransition(to: EditorMode): boolean {
    return to === this.currentMode || (TRANSITIONS[this.currentMode] ?? []).includes(to);
  }

  /**
   * 切模式。非法迁移返回 `false`（不抛错：宿主的按钮状态可能与真实状态不同步，
   * 一个下拉选错不该把编辑器炸掉）。
   */
  set(to: EditorMode, reason?: string): boolean {
    if (to === this.currentMode) return false;
    if (!this.canTransition(to)) return false;
    const from = this.currentMode;
    this.currentMode = to;
    for (const listener of [...this.listeners]) {
      try {
        listener({ from, to, reason });
      } catch (error) {
        console.error('[webpager] mode listener failed', error);
      }
    }
    return true;
  }

  /** 已销毁后调用一律拦下（宿主在 destroyed 之后再 `set('edit')` 是常见笔误） */
  markDestroyed(): void {
    if (this.currentMode === 'destroyed') return;
    const from = this.currentMode;
    this.currentMode = 'destroyed';
    for (const listener of [...this.listeners]) {
      try {
        listener({ from, to: 'destroyed', reason: 'dispose' });
      } catch (error) {
        console.error('[webpager] mode listener failed', error);
      }
    }
  }

  onChange(listener: (event: ModeTransitionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 写操作守卫：不可写时抛 `EditorReadonlyError`，让调用方明确知道被拦了 */
  assertWritable(action = 'write'): void {
    if (!this.canWrite()) throw new EditorReadonlyError(this.currentMode, action);
  }
}

export class EditorReadonlyError extends Error {
  constructor(readonly mode: EditorMode, readonly action: string) {
    super(`编辑器当前为 ${mode} 模式，不允许执行写操作：${action}`);
    this.name = 'EditorReadonlyError';
  }
}