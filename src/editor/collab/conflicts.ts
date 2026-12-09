/**
 * 冲突检测：**同锚点并发插入**。
 *
 * 顺序键能把两个同时插到同一位置的新节点排成确定的一前一后（不会错位），但「谁在前」
 * 是 id 决胜的任意结果。用户看到的可能是「我插的标题在上、对方插的在上」两段都在——
 * 结构没错，但**语义上是重复的**（两人都想当「这里唯一的那一段」）。这种情况机器无法判断
 * 该留哪个，只能标出来让人选。
 *
 * ## 怎么判定「同锚点」
 *
 * 不能只比最终 `ord`：`ordBetween` 是纯函数，两端在同一缝隙插入会算出**同一个键**，
 * 但更多时候两端算出的键并不相同（各自看到的前后邻居不一样）。真正稳定的信号是
 * **插入时的锚点对**（`lo` / `hi`：插入点两侧的兄弟键，null 表示边界）。两端都从
 * 「A 和 B 之间」插入 → 锚点对相同 → 判为冲突。锚点在 `patchOps` 生成顺序键时就已知，
 * 由 `onInsert` 钩子带出来，不需要事后反推。
 *
 * ## 不做的事
 *
 * - 不自动择一：删哪个都是内容损失，交给人；
 * - 不处理「一人插入、另一人删除同一处」：那是撤销/删除语义，不是并发插入；
 * - 不追踪字符级冲突：RGA 已经把并发字符合并进去了，这里只到节点粒度（文本节点的
 *   并发编辑结果会显示在画布上，不需要额外提示）。
 */

export interface InsertAnchor {
  nodeId: string;
  parent: string;
  slot: string;
  lo: string | null;
  hi: string | null;
  /** 毫秒时间戳：只跟「差不多同时」的插入比，几秒前的旧插入不算冲突 */
  at: number;
}

export interface CollabConflict {
  id: string;
  parent: string;
  slot: string;
  /** 我插入的节点 */
  mine: string;
  /** 对方插入的节点 */
  theirs: string;
  peer: string;
  at: number;
}

export interface ConflictTrackerOptions {
  /** 只跟这个窗口内的本地插入比（默认 8s） */
  windowMs?: number;
  /** 表上限，超了丢最旧的（默认 50） */
  max?: number;
  /** 本地插入的节点是否还在：已经删掉的不该再提醒 */
  isAlive?(id: string): boolean;
}

const anchorKey = (info: { parent: string; slot: string; lo: string | null; hi: string | null }): string =>
  `${info.parent}|${info.slot}|${info.lo ?? '^'}|${info.hi ?? '$'}`;

export class ConflictTracker {
  private readonly local: InsertAnchor[] = [];
  private readonly conflicts = new Map<string, CollabConflict>();
  private readonly listeners = new Set<(list: CollabConflict[]) => void>();
  private readonly windowMs: number;
  private readonly max: number;
  private seq = 0;

  constructor(private readonly options: ConflictTrackerOptions = {}) {
    this.windowMs = options.windowMs ?? 8000;
    this.max = options.max ?? 50;
  }

  list(): CollabConflict[] {
    return [...this.conflicts.values()].sort((left, right) => right.at - left.at);
  }

  get size(): number {
    return this.conflicts.size;
  }

  subscribe(listener: (list: CollabConflict[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 记下我插入的节点（`bridge` 在本地生成 op 后调用） */
  noteLocal(inserts: InsertAnchor[]): void {
    const now = Date.now();
    for (const info of inserts) this.local.push({ ...info, at: info.at || now });
    // 只留窗口内的：更早的插入已经「落定」，不该再和后来的插入配对
    const cutoff = now - this.windowMs;
    while (this.local.length > 0 && this.local[0].at < cutoff) this.local.shift();
  }

  /** 收到远端的插入：锚点对与我的某条本地插入相同 → 记一条冲突 */
  noteRemote(peer: string, inserts: InsertAnchor[]): CollabConflict[] {
    const now = Date.now();
    const fresh: CollabConflict[] = [];
    for (const info of inserts) {
      const key = anchorKey(info);
      const hit = this.local.find(
        (mine) =>
          anchorKey(mine) === key &&
          now - mine.at <= this.windowMs &&
          mine.nodeId !== info.nodeId &&
          (this.options.isAlive?.(mine.nodeId) ?? true)
      );
      if (!hit) continue;
      const conflict: CollabConflict = {
        id: `cf${(this.seq += 1)}`,
        parent: info.parent,
        slot: info.slot,
        mine: hit.nodeId,
        theirs: info.nodeId,
        peer,
        at: now
      };
      this.conflicts.set(conflict.id, conflict);
      fresh.push(conflict);
    }
    if (fresh.length > 0) {
      while (this.conflicts.size > this.max) {
        const oldest = this.list().at(-1);
        if (!oldest) break;
        this.conflicts.delete(oldest.id);
      }
      this.notify();
    }
    return fresh;
  }

  /** 找到「这个节点参与的那条冲突」（画布上点节点时用） */
  find(nodeId: string): CollabConflict | null {
    for (const conflict of this.conflicts.values()) {
      if (conflict.mine === nodeId || conflict.theirs === nodeId) return conflict;
    }
    return null;
  }

  /**
   * 解决一条冲突：调用方按 `keep` 删掉另一边，然后告诉自己这条已经处理完。
   * 返回被删掉的节点 id（`null` = 这条冲突已经不在表里）。
   */
  resolve(id: string, keep: 'mine' | 'theirs'): string | null {
    const conflict = this.conflicts.get(id);
    if (!conflict) return null;
    this.conflicts.delete(id);
    this.notify();
    return keep === 'mine' ? conflict.theirs : conflict.mine;
  }

  /** 两边都留着（用户自己决定共存），只从表里移除 */
  dismiss(id: string): void {
    if (!this.conflicts.delete(id)) return;
    this.notify();
  }

  clear(): void {
    this.local.length = 0;
    if (this.conflicts.size === 0) return;
    this.conflicts.clear();
    this.notify();
  }

  private notify(): void {
    const list = this.list();
    for (const listener of this.listeners) listener(list);
  }
}