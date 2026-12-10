/**
 * 批量重绘合并器：只管「期间排队、结束补一次」这一件事。
 *
 * 以前这套住在 `EditorApp` 上（`batchDepth` + `batchPending` + 两个方法），
 * 属于纯机制却占着装配根的行数。抽出来之后 `batch()` 只剩历史折叠那部分，
 * 重绘策略可以单独测，也不必知道编辑器长什么样。
 */
import type { Granularity } from './effects';

export class RenderBatch {
  private depth = 0;
  private pending: Granularity | null = null;

  /** @param apply 真正触发重绘；已销毁时不该重绘，由调用方在回调里判断 */
  constructor(private readonly apply: (granularity: Granularity) => void) {}

  get active(): boolean {
    return this.depth > 0;
  }

  /** 进一层；返回「是不是最外层」——只有最外层该决定开不开事务 */
  enter(): boolean {
    this.depth += 1;
    return this.depth === 1;
  }

  /** 退一层；退到 0 时把攒下的粒度一次性补上（`full` 盖过 `canvas`） */
  leave(): void {
    if (this.depth === 0) return;
    this.depth -= 1;
    if (this.depth > 0) return;
    const granularity = this.pending;
    this.pending = null;
    if (granularity) this.apply(granularity);
  }

  /** 批量期间的粒度合并：全量一旦出现就保持全量 */
  queue(granularity: Granularity): void {
    this.pending = this.pending === 'full' || granularity === 'full' ? 'full' : 'canvas';
  }
}
