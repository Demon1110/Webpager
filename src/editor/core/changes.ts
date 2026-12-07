/**
 * `editor:change` 的合并器（核心层，无 DOM 依赖）。
 *
 * 问题：拖拽、连续调样式、连续 nudge 会逐次 `commit()`，每次一条事件，
 * 插件想统计就得自己 debounce，容易各写一套且难对齐。
 *
 * 解法：这里做 trailing debounce + 最大等待上限：
 * - 距第一次改动超过 `maxWaitMs` 就立刻发一次，避免长时间拖拽期间一条事件都不发；
 * - 窗口内多次改动的 `label` 收进 `labels`，`patches` 累加，`count` 记次数；
 * - `coalesceMs = 0` 时退化成「立即发」，行为与合并前一致。
 */

export interface ChangeFact {
  label: string;
  pageId: string;
  patches: number;
}

export interface CoalescedChange extends ChangeFact {
  /** 窗口内的全部改动标签（按发生顺序） */
  labels: string[];
  /** 窗口内的改动次数 */
  count: number;
}

export interface ChangeCoalescerOptions {
  /** 合并窗口（ms）；0 = 不合并 */
  coalesceMs?: number;
  /** 最长等待（ms）：连续改动持续超过它就先发一次 */
  maxWaitMs?: number;
}

export class ChangeCoalescer {
  private pending: CoalescedChange | null = null;
  private firstAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private coalesceMs: number;
  private maxWaitMs: number;

  constructor(private readonly emit: (change: CoalescedChange) => void, options: ChangeCoalescerOptions = {}) {
    this.coalesceMs = Math.max(0, options.coalesceMs ?? 60);
    this.maxWaitMs = Math.max(this.coalesceMs, options.maxWaitMs ?? 400);
  }

  setOptions(options: ChangeCoalescerOptions): void {
    if (options.coalesceMs !== undefined) this.coalesceMs = Math.max(0, options.coalesceMs);
    if (options.maxWaitMs !== undefined) this.maxWaitMs = Math.max(this.coalesceMs, options.maxWaitMs);
  }

  push(fact: ChangeFact): void {
    const now = Date.now();
    if (this.pending) {
      this.pending.label = fact.label;
      this.pending.pageId = fact.pageId;
      this.pending.patches += fact.patches;
      this.pending.count += 1;
      this.pending.labels.push(fact.label);
    } else {
      this.pending = { ...fact, labels: [fact.label], count: 1 };
      this.firstAt = now;
    }

    if (this.coalesceMs === 0) {
      this.flush();
      return;
    }

    const waited = now - this.firstAt;
    if (waited >= this.maxWaitMs) {
      this.flush();
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    const delay = Math.min(this.coalesceMs, this.maxWaitMs - waited);
    this.timer = setTimeout(() => this.flush(), delay);
  }

  /** 立即发出挂起的改动（导出前、宿主主动同步时调用） */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const change = this.pending;
    this.pending = null;
    if (!change) return;
    try {
      this.emit(change);
    } catch (error) {
      console.error('[webpager] editor:change 处理器抛错', error);
    }
  }

  /** 丢弃挂起的改动（销毁时用，避免向已拆的编辑器发事件） */
  cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }

  get pendingCount(): number {
    return this.pending?.count ?? 0;
  }
}
