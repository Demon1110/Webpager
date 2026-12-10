/**
 * 内置提交副作用集合（核心层契约 + 注入式宿主）。
 *
 * 从 app.ts 搬出的原因：commit 的副作用本就该是可声明、可测试的，
 * 放在 5000 行的编排层里既难读又让 app.ts 继续膨胀。
 * 这里只描述「提交后要做哪些事」，具体怎么做由宿主通过 BuiltinEffectsHost 注入。
 *
 * 顺序即语义：lifecycle → history → sync → persist → render → broadcast → undo-state。
 */

import type { EffectPipeline, EffectContext } from './effects';

/** 内置副作用需要的宿主能力（窄端口，避免反向依赖 app.ts） */
export interface BuiltinEffectsHost {
  persist(): void;
  render(): void;
  renderCanvas(): void;
  broadcastChange(fact: { label: string; pageId: string; patches: number }): void;
  notifyHistoryButtons(): void;
  notifyUndo(): void;
  notifyNodeLifecycle(pageId: string, patches: readonly import('../commands/patch').Patch[]): void;
  recordHistory(input: {
    pageId: string;
    command: import('../commands/patch').Command;
    inverse: unknown;
    mergeKey?: string;
    withinMs?: number;
  }): void;
  pushSync(command: import('../commands/patch').Command, pageId: string): void;
  pushCrdt(command: import('../commands/patch').Command, pageId: string): void;
}

/** 注册全部内置副作用，返回逐个注销函数（便于局部替换/测试） */
export function registerBuiltinEffects(effects: EffectPipeline<unknown>, host: BuiltinEffectsHost): Array<() => void> {
  const offs: Array<() => void> = [];
  const use = (effect: Parameters<EffectPipeline<unknown>['use']>[0]) => offs.push(effects.use(effect));

  // 节点提交的四段副作用：没有 commit 元数据时自动跳过（撤销/主题提交等场景）
  use({
    id: 'node-lifecycle',
    order: 5,
    run: (_editor, ctx: EffectContext) => {
      if (ctx.commit) host.notifyNodeLifecycle(ctx.pageId, ctx.commit.patches);
    }
  });
  use({
    id: 'history',
    order: 6,
    run: (_editor, ctx: EffectContext) => {
      const meta = ctx.commit;
      if (!meta || ctx.silent) return;
      host.recordHistory({
        pageId: ctx.pageId,
        command: meta.command,
        inverse: meta.inverse,
        mergeKey: meta.mergeKey,
        withinMs: meta.withinMs
      });
    }
  });
  use({
    id: 'sync',
    order: 7,
    run: (_editor, ctx: EffectContext) => {
      const meta = ctx.commit;
      if (!meta || meta.remote) return;
      host.pushSync(meta.command, ctx.pageId);
      host.pushCrdt(meta.command, ctx.pageId);
    }
  });
  use({ id: 'persist', order: 10, run: () => host.persist() });
  use({
    id: 'render',
    order: 20,
    run: (_editor, ctx: EffectContext) => {
      if (ctx.granularity === 'none') return;
      // 批量期间的排队由 render/renderCanvas 自己处理，这里只做粒度分派
      if (ctx.granularity === 'full') host.render();
      else host.renderCanvas();
    }
  });
  use({
    id: 'broadcast',
    order: 30,
    run: (_editor, ctx: EffectContext) =>
      host.broadcastChange({ label: ctx.label, pageId: ctx.pageId, patches: ctx.patchCount })
  });
  use({ id: 'undo-state', order: 40, run: () => { host.notifyHistoryButtons(); host.notifyUndo(); } });

  return offs;
}
