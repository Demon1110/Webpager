/**
 * 离线编辑的「未发出的操作」存放处（outbox / 日志）。
 *
 * ## 为什么只存「没发出去的 op」而不是整份操作历史
 *
 * CRDT 的 op 是幂等的：同一条 op 发两次、乱序到达都无害。所以离线期间要保住的只是
 * **还没被对端看到的那几条**。落地成 JSON 后，页面刷新、进程重启都能接着发。
 *
 * 这比「离线期间重建整份工程」轻得多，也不需要版本向量——只要宿主在每次成功
 * 「发出」（send 不抛错就算交出）后清掉 outbox 即可。
 *
 * ## 已知边界
 *
 * - **至少一次，不是恰好一次**：进程在 send 之后、`clear` 之前崩掉会重发一遍；
 *   op 幂等，重发无害，只是浪费带宽。
 * - **只保 op，不保工程**：离线期间的编辑本来就在本地 doc 里；刷新页面后 doc 是从
 *   `project` 重新种出来的，那些「还没发出去的 op」如果引用了刷新前才有的节点，
 *   重放时会被内核当成孤儿丢掉。所以本模块更适合「断线不断页」，长时间离线请宿主
 *   另外持久化 `project` 快照。
 * - **存储可插拔**：默认 `localStorage`（SSR / 隐私模式下降级成内存），宿主要换成
 *   IndexedDB 或服务端草稿箱，实现 `OutboxStore` 两个方法即可。
 */
import type { CrdtOp } from './doc';

export interface OutboxStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** 内存兜底：没有 localStorage（SSR、隐私模式下抛错）时用 */
export function createMemoryStore(): OutboxStore {
  const map = new Map<string, string>();
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => void map.set(key, value),
    remove: (key) => void map.delete(key)
  };
}

/** 默认存储：localStorage 可用就用，否则内存（构造时探测一次，不在每次写入时 try/catch） */
export function createDefaultStore(probeKey = '__wp_probe__'): OutboxStore {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return createMemoryStore();
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return {
      get: (key) => storage.getItem(key),
      set: (key, value) => storage.setItem(key, value),
      remove: (key) => storage.removeItem(key)
    };
  } catch {
    return createMemoryStore();
  }
}

export interface OutboxOptions {
  /** 键名：同一浏览器里多个文档 / 多个协作者要分开 */
  key: string;
  store?: OutboxStore;
  /** 上限保护：超了丢最旧的（宁可丢离线改动，也不要把存储写爆） */
  limit?: number;
}

/**
 * 未发出操作的队列，只做三件事：存、取、清。
 *
 * 不做「按 op 去重」：CRDT 层已经有指纹去重（`CollabDoc.apply`），这里去重反而容易
 * 在并发写入时把没发出去的那条误判成重复。
 */
export class OutboxJournal {
  private ops: CrdtOp[] = [];
  private readonly store: OutboxStore;
  private readonly key: string;
  private readonly limit: number;

  constructor(options: OutboxOptions) {
    this.key = options.key;
    this.store = options.store ?? createDefaultStore();
    this.limit = options.limit ?? 2000;
    this.load();
  }

  get size(): number {
    return this.ops.length;
  }

  /** 追加一批（通常是「这次没能发出去」的那些），并落盘 */
  append(ops: CrdtOp[]): void {
    if (ops.length === 0) return;
    this.ops.push(...ops);
    if (this.ops.length > this.limit) this.ops = this.ops.slice(this.ops.length - this.limit);
    this.persist();
  }

  /** 取一份快照（不清空）：重放失败时还能再试 */
  pending(): CrdtOp[] {
    return [...this.ops];
  }

  /** 重放成功后清空 */
  clear(): void {
    this.ops = [];
    this.store.remove(this.key);
  }

  /** 只丢掉已确认发出的那几条（多条并发重放时用前缀匹配） */
  ack(count: number): void {
    if (count <= 0) return;
    this.ops = this.ops.slice(count);
    if (this.ops.length === 0) this.store.remove(this.key);
    else this.persist();
  }

  private load(): void {
    const raw = this.store.get(this.key);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) this.ops = parsed as CrdtOp[];
    } catch {
      // 存储里的内容坏了就当没有：留着只会让每次启动都抛错
      this.store.remove(this.key);
    }
  }

  private persist(): void {
    try {
      this.store.set(this.key, JSON.stringify(this.ops));
    } catch {
      // 配额满 / 隐私模式：退化成纯内存，不打断编辑
      this.store.remove(this.key);
    }
  }
}