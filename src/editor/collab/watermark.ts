/**
 * 版本向量与水线（compact 的安全边界）。
 *
 * ## 为什么单靠 lamport 数当水线不安全
 *
 * `doc.lamport` 是一个**标量**：收到一个 clock=100 的 op 就抬到 100，但它不代表
 * 「clock ≤ 100 的操作我全都见过」——中间那些 op 可能正躺在网络里。
 * 两个副本各自报一个 lamport 数，取最小值只是「大家都到过这个高度」，
 * 而不是「大家都看全了这个高度以下的东西」。拿它当回收边界，
 * 会删掉某些端还没收到、但之后会引用到的字符。
 *
 * ## 所以用向量
 *
 * 每个副本维护 `{replica → 见过的最大 clock}`。两个向量取**逐分量最小值**才是
 * 安全水线：分量 `(r, c)` 表示「所有端都见过 r 的第 c 号 op 及之前的」。回收时按
 * `stamp` 的 `(replica, clock)` 落到这个矩阵里判断，而不是比大小。
 *
 * 缺键按 0 处理：某个端从没上报过，它对任何 replica 的分量都是 0，水线也就是 0
 * （什么都不回收）。这条默认值让「忘了 report」的后果是**不回收**而不是**删错**。
 */
import type { Stamp } from './doc';

export type VersionVector = Record<string, number>;

/** 空向量：什么都没确认过 */
export function emptyVector(): VersionVector {
  return {};
}

/** 逐分量取大（合并本地视图与收到的视图） */
export function mergeVector(into: VersionVector, from: VersionVector): VersionVector {
  const out: VersionVector = { ...into };
  for (const [replica, clock] of Object.entries(from)) {
    if (clock > (out[replica] ?? 0)) out[replica] = clock;
  }
  return out;
}

/**
 * 逐分量取小（键取并集）。
 *
 * 并集很关键：任何一方缺这个键，说明**它没见过那个 replica 的任何 op**，
 * 该分量为 0。这只在「两个视图的键都可靠」时才等于「两者都确认为真的前缀」，
 * 所以调用方必须保证：连上但还没上报的端，要以空向量 `{}` 登记进来
 * （`CrdtSync.receive` 收到任何消息时就这么做），否则它会被当成不存在。
 */
export function minVector(a: VersionVector, b: VersionVector): VersionVector {
  const out: VersionVector = {};
  for (const replica of new Set([...Object.keys(a), ...Object.keys(b)])) {
    out[replica] = Math.min(a[replica] ?? 0, b[replica] ?? 0);
  }
  return out;
}

/** 某个戳是否已被水线覆盖（可以安全回收） */
export function covers(vector: VersionVector, stamp: Pick<Stamp, 'clock' | 'replica'>): boolean {
  return (vector[stamp.replica] ?? 0) >= stamp.clock;
}

/** 把 `(replica, clock)` 记进向量（取大） */
export function bump(vector: VersionVector, replica: string, clock: number): VersionVector {
  if ((vector[replica] ?? 0) >= clock) return vector;
  return { ...vector, [replica]: clock };
}

export interface WatermarkTrackerOptions {
  /** 本端 id（只作诊断与自检：水线里必须包含它） */
  self: string;
  /** 超过这个时间没上报的端从水线里剔除（默认 15s，约 5 个心跳） */
  timeoutMs?: number;
  now?(): number;
}

/**
 * 收集各端的版本向量，算出「所有活跃端都确认过」的水线。
 *
 * 只做算术，不做 IO：谁来喂数据（WebSocket / BroadcastChannel / 服务端）由宿主决定。
 * 服务端形态就是这个类的单实例：每个连接 `report()` 一次，然后广播 `watermark()`；
 * 纯对等形态则是每个端各持一个实例，收到别人的 ack 就 `report()`。
 */
export class WatermarkTracker {
  private readonly views = new Map<string, { vector: VersionVector; at: number }>();
  private readonly self: string;
  private readonly timeoutMs: number;
  private readonly now: () => number;

  constructor(options: WatermarkTrackerOptions) {
    this.self = options.self;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.now = options.now ?? (() => Date.now());
  }

  /** 记录某端上报的向量（同一端后到覆盖先到） */
  report(peer: string, vector: VersionVector, at = this.now()): void {
    this.views.set(peer, { vector: { ...vector }, at });
  }

  /** 端离线 / 关闭：立刻把它从水线里摘掉，否则水线永远停在它最后上报的位置 */
  forget(peer: string): void {
    this.views.delete(peer);
  }

  /** 剔除超时未上报的端，返回被剔除的 id */
  prune(at = this.now()): string[] {
    const dropped: string[] = [];
    for (const [peer, view] of this.views) {
      if (peer === this.self) continue;
      if (at - view.at > this.timeoutMs) {
        this.views.delete(peer);
        dropped.push(peer);
      }
    }
    return dropped;
  }

  /**
   * 当前水线：所有活跃端的逐分量最小。
   *
   * 一个视图都没有时返回 `{}`（= 什么都不回收）。这不是保守过度：
   * 连自己都没上报，说明调用方还没准备好，宁可不回收。
   */
  watermark(at = this.now()): VersionVector {
    this.prune(at);
    const views = [...this.views.values()];
    if (views.length === 0) return {};
    let result = views[0]!.vector;
    for (let i = 1; i < views.length; i += 1) result = minVector(result, views[i]!.vector);
    return result;
  }

  /** 当前参与计算的端（含自己） */
  peers(): string[] {
    return [...this.views.keys()];
  }

  /** 某端最后一次上报的向量（诊断用） */
  viewOf(peer: string): VersionVector | null {
    const view = this.views.get(peer);
    return view ? { ...view.vector } : null;
  }
}