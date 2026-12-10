/**
 * 提交后的副作用管线。
 *
 * 起因：`commit()` 里硬编码了「落盘 → 重绘 → 广播 change → 通知撤销按钮」四段，
 * `commitSnapshot()` 与 `commitTheme()` 又各自抄了一遍（顺序还不完全一样）。
 * 想加一件事（比如提交后跑校验、只广播不重绘）就得改三处方法签名。
 *
 * 现在三处都只做「应用补丁 + 入历史栈」，然后 `effects.run(ctx)`；
 * 谁关心这次改动，谁注册一个 effect。
 *
 * 约定：
 * - 按 `order` 升序执行，同序按注册先后；
 * - 单个 effect 抛错只告警，不影响其它 effect（跟 `export/generators` 一致）；
 * - effect 本身不认识编辑器类型，泛型由调用方给。
 */

/** 这次提交要让界面刷新到什么程度 */
export type Granularity = 'full' | 'canvas' | 'none';

/** 一次节点提交的结构化信息；只有节点 commit 才有，快照/主题提交没有 */
export interface CommitMeta {
  command: import('../commands/patch').Command;
  patches: readonly import('../commands/patch').Patch[];
  inverse: unknown;
  mergeKey?: string;
  withinMs?: number;
  /** 远端回放：不再发回同步通道 */
  remote: boolean;
}

export interface EffectContext {
  /** 撤销栈上显示的动作名，例如「修改字号」 */
  label: string;
  pageId: string;
  /** 本次提交包含的补丁条数（`EditorApp` 的 change 事件里要用） */
  patchCount: number;
  /** `full` = 连检查器一起重绘；`canvas` = 只重绘画布；`none` = 不重绘 */
  granularity: Granularity;
  /** 是否静默提交（不进撤销栈） */
  silent: boolean;
  /** 节点提交才有；撤销/重做/主题提交等无补丁场景缺省 */
  commit?: CommitMeta;
}

export interface Effect<TEditor> {
  id: string;
  /** 越小越先执行，默认 100 */
  order?: number;
  run(editor: TEditor, ctx: EffectContext): void;
}

export class EffectPipeline<TEditor> {
  private readonly effects = new Map<string, Effect<TEditor>>();
  private readonly warn: (message: string, error: unknown) => void;

  constructor(options: { onError?: (message: string, error: unknown) => void } = {}) {
    this.warn = options.onError ?? ((message, error) => console.warn(message, error));
  }

  /** 注册（同 id 替换）；返回注销函数 */
  use(effect: Effect<TEditor>): () => void {
    this.effects.set(effect.id, effect);
    return () => {
      if (this.effects.get(effect.id) === effect) this.effects.delete(effect.id);
    };
  }

  get(id: string): Effect<TEditor> | null {
    return this.effects.get(id) ?? null;
  }

  /** 按 order 排序后的 id 列表（调试 / 测试用） */
  ids(): string[] {
    return this.sorted().map((effect) => effect.id);
  }

  run(editor: TEditor, ctx: EffectContext): void {
    for (const effect of this.sorted()) {
      try {
        effect.run(editor, ctx);
      } catch (error) {
        this.warn(`[webpager] effect ${effect.id} 执行失败`, error);
      }
    }
  }

  private sorted(): Effect<TEditor>[] {
    // Map 保持插入顺序，sort 是稳定的：同 order 按注册先后
    return [...this.effects.values()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }
}