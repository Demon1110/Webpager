/**
 * 协作事件溯源存储（collab 层）。
 *
 * 与 OutboxJournal 的区别：
 * - OutboxJournal 只存「还没发出去」的 op，发完即清，是传输层的临时队列；
 * - EventStore 存「发生过的一切」，只增不可变，是持久化的事实来源，支撑回放 / 审计 / 快照。
 *
 * 设计要点：
 * - 事件是带序号的 CrdtOp 信封（DomainEvent）。保留 CrdtOp 原样，不重新编码，
 *   因此回放时直接用 CollabDoc.apply()，幂等与偏序语义完全复用，不引入第二套合并逻辑。
 * - 快照：在某序号处保存聚合的物化状态（Project 快照 + 已应用序号），回放时从快照之后开始，
 *   避免冷启动重放全量事件。快照由宿主提供 capture/restore 回调，本模块不认识 Project 结构。
 * - 存储后端沿用 OutboxStore 接口（get/set/remove），可落 localStorage / IndexedDB / 服务端。
 */

import type { CrdtOp, Stamp } from './doc';
import { createDefaultStore, type OutboxStore } from './journal';

/** 领域事件：CrdtOp 信封 + 溯源元数据 */
export interface DomainEvent {
  /** 单调递增序号（本地写序号，用于回放定位） */
  seq: number;
  /** 事件 id = op 指纹，保证幂等（重放同一 op 不会重复应用） */
  id: string;
  op: CrdtOp;
  /** 产生事件的时间戳（审计用） */
  at: string;
  /** 来源：local=本地编辑，remote=远端合并，import=整体导入 */
  origin: 'local' | 'remote' | 'import';
}

/** 快照：聚合在 seq 处的物化状态 */
export interface Snapshot<S = unknown> {
  seq: number;
  state: S;
  at: string;
}

export interface EventStoreOptions<S = unknown> {
  /** 事件日志存储键 */
  key?: string;
  /** 快照存储键（缺省 = 事件键 + '.snapshot'） */
  snapshotKey?: string;
  store?: OutboxStore;
  /** 事件日志上限，超出后要求先做快照（0 = 不限） */
  limit?: number;
  /** 物化状态序列化（宿主导出 Project） */
  capture?: () => S;
  /** 物化状态还原（宿主把快照灌回编辑器） */
  restore?: (state: S) => void;
}

/** 用 op 的 stamp + kind + 关键字段生成稳定指纹（与 doc.ts 的 opFingerprint 同口径） */
export function eventIdOf(op: CrdtOp): string {
  const stamp: Stamp = op.stamp;
  const base = `${op.kind}:${stamp.clock}:${stamp.replica}`;
  switch (op.kind) {
    case 'node':
      return `${base}:${op.id}:${op.place ? `${op.place.parent}/${op.place.slot}/${op.place.ord}` : ''}`;
    case 'meta':
      return `${base}:${op.key}`;
    case 'text':
      return `${base}:${op.nodeId}`;
  }
}

/**
 * 只增事件日志。每个编辑器实例一个，不共享模块级状态。
 */
export class EventStore<S = unknown> {
  private readonly store: OutboxStore;
  private readonly key: string;
  private readonly snapshotKey: string;
  private readonly limit: number;
  private events: DomainEvent[] = [];
  private snapshot: Snapshot<S> | null = null;
  private seq = 0;

  constructor(options: EventStoreOptions<S> = {}) {
    this.key = options.key ?? 'wp.events';
    this.snapshotKey = options.snapshotKey ?? `${this.key}.snapshot`;
    this.store = options.store ?? createDefaultStore();
    this.limit = Math.max(0, options.limit ?? 0);
    this.load();
  }

  get size(): number {
    return this.events.length;
  }

  get lastSeq(): number {
    return this.seq;
  }

  get snapshotSeq(): number {
    return this.snapshot?.seq ?? 0;
  }

  /** 追加事件；op 指纹重复则忽略（幂等） */
  append(op: CrdtOp, origin: DomainEvent['origin'] = 'local'): DomainEvent | null {
    const id = eventIdOf(op);
    if (this.events.some((e) => e.id === id)) return null;
    const event: DomainEvent = { seq: ++this.seq, id, op, at: new Date().toISOString(), origin };
    this.events.push(event);
    this.persist();
    return event;
  }

  /** 批量追加，返回真正新增的条数 */
  appendAll(ops: CrdtOp[], origin: DomainEvent['origin'] = 'local'): number {
    let n = 0;
    for (const op of ops) if (this.append(op, origin)) n += 1;
    return n;
  }

  /** 取快照之后要重放的事件（供回放器用） */
  since(seq: number): DomainEvent[] {
    return this.events.filter((e) => e.seq > seq);
  }

  /** 全量事件（导出审计用） */
  all(): DomainEvent[] {
    return [...this.events];
  }

  /**
   * 在指定序号处打快照。capture 返回当前物化状态；之后的回放从该 seq 之后开始。
   */
  makeSnapshot(seq: number, state: S): Snapshot<S> {
    this.snapshot = { seq, state, at: new Date().toISOString() };
    this.persistSnapshot();
    this.trim();
    return this.snapshot;
  }

  getSnapshot(): Snapshot<S> | null {
    return this.snapshot ? { ...this.snapshot } : null;
  }

  /** 清空日志与快照（整体导入新工程时） */
  clear(): void {
    this.events = [];
    this.snapshot = null;
    this.seq = 0;
    this.store.remove(this.key);
    this.store.remove(this.snapshotKey);
  }

  private trim(): void {
    if (this.limit === 0 || this.events.length <= this.limit) return;
    // 快照之前的事件可以安全丢弃——回放会从快照恢复
    const keepFrom = this.snapshot?.seq ?? 0;
    this.events = this.events.filter((e) => e.seq > keepFrom);
    this.persist();
  }

  private load(): void {
    const raw = this.store.get(this.key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as DomainEvent[];
        if (Array.isArray(parsed)) {
          this.events = parsed;
          this.seq = parsed.reduce((max, e) => Math.max(max, e.seq), 0);
        }
      } catch {
        this.store.remove(this.key);
      }
    }
    const snapRaw = this.store.get(this.snapshotKey);
    if (snapRaw) {
      try {
        this.snapshot = JSON.parse(snapRaw) as Snapshot<S>;
      } catch {
        this.store.remove(this.snapshotKey);
      }
    }
  }

  private persist(): void {
    try {
      this.store.set(this.key, JSON.stringify(this.events));
    } catch {
      this.store.remove(this.key);
    }
  }

  private persistSnapshot(): void {
    try {
      this.store.set(this.snapshotKey, JSON.stringify(this.snapshot));
    } catch {
      this.store.remove(this.snapshotKey);
    }
  }
}

/**
 * 回放：把事件折叠进聚合，返回生效条数。
 * applyFn 由调用方注入（通常是 doc.apply.bind(doc)），本模块不依赖 CollabDoc 具体实例。
 */
export function replay(events: DomainEvent[], applyFn: (op: CrdtOp) => boolean): number {
  let applied = 0;
  for (const e of events) if (applyFn(e.op)) applied += 1;
  return applied;
}
