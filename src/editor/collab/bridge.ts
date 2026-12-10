/**
 * 协作通道（CRDT 版）：把编辑器的本地命令换成可合并的操作，并接收远端的操作。
 *
 * 与 `core/sync.ts` 的 `SyncBridge` 的区别：
 *
 * | | `SyncBridge`（P10） | `CrdtSync`（本轮） |
 * | --- | --- | --- |
 * | 发的东西 | 整条 `Command`（路径 + 快照） | `CrdtOp`（稳定 id + 顺序键 + 字段戳） |
 * | 同时改 | 后到者覆盖 | 按字段 LWW 合并，结构不错位 |
 * | 乱序 / 重复投递 | 靠 seq 卡住，缺口要整档重同步 | 天然幂等，顺序无关 |
 * | 丢消息 | 报 `onGap` | 仍然需要（丢一条就永久分叉）→ 提供 `fullState()` 兜底 |
 *
 * 用法（宿主侧）：
 *
 * ```ts
 * const sync = new CrdtSync({
 *   selfId: 'alice',
 *   project: editor.getProject(),
 *   transport: wsTransport,
 *   apply: (project) => editor.applyRemoteProject(project)
 * });
 * editor.attachCrdt(sync);
 * sync.start();
 * ```
 */
import type { Command, Patch } from '../commands/patch';
import type { HistoryEntry } from '../core/history';
import type { Project } from '../model/types';
import { CollabDoc, type CrdtOp, type DocView } from './doc';
import type { EventStore } from './eventStore';
import { ConflictTracker, type InsertAnchor } from './conflicts';
import { OutboxJournal, type OutboxOptions } from './journal';
import { opsFromCommand } from './patchOps';
import { projectFromDoc, seedDocFromProject } from './projectSync';
import { WatermarkTracker, type VersionVector } from './watermark';

export type CrdtMessage =
  | { kind: 'ops'; from: string; ops: CrdtOp[] }
  /** 全量对账：新端接入、或怀疑丢消息时用 */
  | { kind: 'state'; from: string; view: DocView }
  /** 请求对方把全量状态发过来 */
  | { kind: 'state-request'; from: string }
  /** 在线状态 / 光标（`presence.ts` 用同一根通道；文档内核直接忽略） */
  | { kind: 'presence'; from: string; state: unknown }
  /**
   * 进度上报：`vector` 是发送方见过的 `{replica → 最大 clock}`。
   * 各端交换它，逐分量取最小就是水线（`watermark.ts`）——compact 的上界。
   * 单独一种消息而不是塞进 ops：它不进内核、不产生 lamport 推进。
   */
  | { kind: 'ack'; from: string; vector: VersionVector };

export interface CrdtTransport {
  send(message: CrdtMessage): void;
  subscribe(handler: (message: CrdtMessage) => void): () => void;
}

export interface CrdtSyncOptions {
  selfId: string;
  /** 初始基线：两端必须来自同一份工程，否则 id 对不上、合并没有意义 */
  project: Project;
  transport: CrdtTransport;
  /** 合并结果落到编辑器（通常 `editor.applyRemoteProject`） */
  apply(project: Project): void;
  onError?(error: Error): void;
  /**
   * 离线 outbox：断线期间没发出去的 op 落盘，`start()` / `setOnline(true)` 时重放。
   * 传配置对象会自动建 `OutboxJournal`，也可以直接传实例（多个同步器共用一份日志）。
   */
  journal?: OutboxOptions | OutboxJournal;
  /**
   * 事件溯源日志（可选）：本地发出的 op 记 local、收到的 op 记 remote，
   * 支撑回放 / 审计 / 快照。不传则完全按旧行为运行。
   */
  eventStore?: EventStore;
  /**
   * 写多少条 op 后自动广播一次版本向量（默认 20）。
   * 水线靠 ack 推进，报得太少回收不动，报得太勤白占带宽。
   */
  ackEvery?: number;
}

export class CrdtSync {
  readonly doc: CollabDoc;
  private unsubscribe: (() => void) | null = null;
  private applying = 0;
  /** 命令 id → 提交时的内核时钟（撤销的冲突基线） */
  private readonly baselines = new Map<string, number>();
  /** 离线期间没发出去的 op（可选：宿主给 `journal` 才有） */
  private readonly journal: OutboxJournal | null;
  /** 同锚点并发插入的检测表（永远可用，画布据此提示「这块两边都插了」） */
  readonly conflicts: ConflictTracker;
  /**
   * 各端的版本向量汇总，用来算「所有端都确认到哪」（水线）。
   *
   * 自己也会被 `report` 进来，所以单端场景水线 = 自己的向量（可以正常回收）；
   * 一旦有第二个端连上但还没上报，它的分量是 0，水线随之归零——宁可不回收。
   */
  private readonly acks: WatermarkTracker;
  private online = true;
  /** 距上次广播 ack 又写了多少条 op（达到 `ackEvery` 就再报一次） */
  private sinceAck = 0;

  constructor(private readonly options: CrdtSyncOptions) {
    this.doc = new CollabDoc(options.selfId);
    seedDocFromProject(this.doc, options.project);
    const journal = options.journal;
    this.journal =
      journal instanceof OutboxJournal
        ? journal
        : journal
          ? new OutboxJournal(journal)
          : null;
    this.conflicts = new ConflictTracker({ isAlive: (id) => this.doc.isAlive(id) });
    this.acks = new WatermarkTracker({ self: options.selfId });
    // 自己也要在册，否则单端场景水线永远是空向量（等于什么都不回收）
    this.acks.report(options.selfId, this.doc.vector(), 0);
  }

  get selfId(): string {
    return this.options.selfId;
  }

  /** 内核当前投影出来的工程 */
  get project(): Project {
    return projectFromDoc(this.doc);
  }

  /** 是否正在应用远端操作（宿主可用它避免在回放期间做重活） */
  get isApplying(): boolean {
    return this.applying > 0;
  }

  /** 还压着没发出去的 op 条数（没接 journal 时恒为 0） */
  get pending(): number {
    return this.journal?.size ?? 0;
  }

  /** 回收墓碑：`upto` 见 `CollabDoc.compact`（向量或标量；默认「全部副本都同步过」） */
  compact(upto?: number | VersionVector): { nodes: number; chars: number } {
    return this.doc.compact(upto);
  }

  /**
   * 按水线回收：先把本地进度报进表，再按「所有端都确认过」的那条线回收。
   *
   * 这是多端场景下**唯一安全**的回收入口。`compact()` 不带参用 `Infinity`
   * 只在单机 / 确定所有人都已下线时成立。
   */
  compactSafe(): { nodes: number; chars: number; watermark: VersionVector } {
    this.acks.report(this.selfId, this.doc.vector());
    const watermark = this.acks.watermark();
    // 空向量（连自己都算不出来）= 不回收，交回去让宿主知道为什么没动
    if (Object.keys(watermark).length === 0) return { nodes: 0, chars: 0, watermark };
    const { nodes, chars } = this.doc.compact(watermark);
    return { nodes, chars, watermark };
  }

  /** 当前水线：所有活跃端逐分量取最小；`{}` 表示还不敢回收 */
  watermark(): VersionVector {
    this.acks.report(this.selfId, this.doc.vector());
    return this.acks.watermark();
  }

  /** 主动上报一次「我看到哪了」，并广播给其他端（宿主也可以定时调） */
  announceAck(): void {
    this.sinceAck = 0;
    const vector = this.doc.vector();
    this.acks.report(this.selfId, vector);
    const message: CrdtMessage = { kind: 'ack', from: this.selfId, vector };
    if (!this.online) return;
    try {
      this.options.transport.send(message);
    } catch (error) {
      // ack 丢了不影响正确性（下一轮还会报），不要让它拖垮调用方
      this.options.onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** 某端已断开：把它从水线里摘掉，否则水线会永远卡在它最后上报的位置 */
  forgetPeer(peer: string): void {
    this.acks.forget(peer);
  }

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.options.transport.subscribe((message) => this.receive(message));
    // 上线先把离线期间攒的 op 补发出去（幂等，重复发无害），再报到
    this.flush();
    this.announceAck();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /**
   * 断线 / 恢复。
   *
   * 断线期间本地照常编辑：op 直接进 outbox，不碰 transport（多数 WebSocket 实现
   * 在断开时 send 是静默丢消息的，不抛错，靠它判断不可靠）。恢复时 `flush()` 一次补齐。
   */
  setOnline(online: boolean): void {
    this.online = online;
    if (!online) return;
    this.flush();
    // 重连先报一次：对面可能等这条 ack 才能推进水线
    this.announceAck();
  }

  get isOnline(): boolean {
    return this.online;
  }

  /** 把 outbox 里的 op 发出去并清账，返回发了几条 */
  flush(): number {
    if (!this.journal || !this.online) return 0;
    const pending = this.journal.pending();
    if (pending.length === 0) return 0;
    try {
      this.options.transport.send({ kind: 'ops', from: this.selfId, ops: pending });
      this.journal.ack(pending.length);
      return pending.length;
    } catch (error) {
      this.options.onError?.(error instanceof Error ? error : new Error(String(error)));
      return 0;
    }
  }

  /** 发一批 op：在线直接发；断线或发送抛错就压进 outbox，等下次 flush */
  private dispatch(ops: CrdtOp[]): void {
    if (ops.length === 0) return;
    // 事件溯源：本地产生的 op 一律入日志（在线/离线都算已发生），与传输成败无关
    this.options.eventStore?.appendAll(ops, 'local');
    if (!this.online) {
      this.journal?.append(ops);
      return;
    }
    try {
      this.options.transport.send({ kind: 'ops', from: this.selfId, ops });
    } catch (error) {
      this.journal?.append(ops);
      this.options.onError?.(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    // 写够一批就顺手上报一次进度：水线要往前走，compact 才有得回收
    this.sinceAck += ops.length;
    if (this.sinceAck >= (this.options.ackEvery ?? 20)) this.announceAck();
  }

  /** 编辑器每次本地提交后调用（`EditorApp.attachCrdt` 会自动接上） */
  pushCommand(command: Command, pageId: string): void {
    // 远端回放期间产生的本地提交不再往外发（applyRemoteProject 走的是整体替换，一般不会有，
    // 但宿主可能在 merge 回调里顺手改东西，这里兜一层）
    if (this.applying > 0) return;
    // 记下「这条命令提交时内核的时钟」：撤销时拿它判断其后有没有别人动过同一节点
    this.baselines.set(command.id, this.doc.lamport);
    try {
      const inserts: InsertAnchor[] = [];
      const ops = opsFromCommand(this.doc, this.project, pageId, command, {
        onInsert: (info) => inserts.push({ ...info, at: Date.now() })
      });
      // 记下「我插在哪两个兄弟之间」：远端插到同一锚点对时要提示冲突
      this.conflicts.noteLocal(inserts);
      this.dispatch(ops);
    } catch (error) {
      this.options.onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * 撤销 / 重做要广播出去的那一半（本地项目已经由 `HistoryStack` 改过，这里只补内核）。
   *
   * 两件事：
   * 1. **只撤我的**：命令栈本来就只记本地命令，所以别人的历史我根本撤不到；
   * 2. **不覆盖别人后做的改动**：拿提交时的时钟当基线，逐条 patch 检查目标节点的字段戳 /
   *    字符时钟——只要有别人在基线之后写过，这条 patch 就跳过（返回的 `skipped` 让调用方提示用户），
   *    否则「我撤销我的加粗」会把对方紧接着改的字色一起撤回去。
   *
   * 跳过是逐 patch 的：一条命令里「删节点」被跳过，不代表同一命令里的「改标题」也要跳过。
   */
  broadcastHistoryEntry(entry: HistoryEntry, direction: 'undo' | 'redo'): { pushed: number; skipped: number } {
    if (this.applying > 0 || entry.kind !== 'node') return { pushed: 0, skipped: 0 };
    const patches = direction === 'undo' ? entry.inverse.patches : entry.command.patches;
    const baseline = this.baselines.get(entry.command.id);
    const kept: Patch[] = [];
    let skipped = 0;
    for (const patch of patches) {
      if (this.conflicted(patch, baseline)) skipped += 1;
      else kept.push(patch);
    }
    if (kept.length === 0) return { pushed: 0, skipped };
    try {
      const ops = opsFromCommand(this.doc, this.project, entry.pageId, { ...entry.command, patches: kept });
      this.dispatch(ops);
      return { pushed: ops.length > 0 ? kept.length : 0, skipped };
    } catch (error) {
      this.options.onError?.(error instanceof Error ? error : new Error(String(error)));
      return { pushed: 0, skipped };
    }
  }

  /** 这条 patch 的目标节点在基线之后有没有被别人写过 */
  private conflicted(patch: Patch, baseline: number | undefined): boolean {
    if (baseline === undefined) return false;
    const nodeId = patch.path.at(-1);
    if (!nodeId) return false;
    for (const stamp of Object.values(this.doc.fieldStampsOf(nodeId))) {
      if (stamp.replica !== this.selfId && stamp.clock > baseline) return true;
    }
    return this.doc.foreignTextClock(nodeId, this.selfId) > baseline;
  }

  /** 主动要一次全量（新接入 / 发现分叉时） */
  requestState(): void {
    this.options.transport.send({ kind: 'state-request', from: this.selfId });
  }

  /** 把本地全量状态发出去（对方 `state-request` 或定期对账时用） */
  broadcastState(): void {
    this.options.transport.send({ kind: 'state', from: this.selfId, view: this.doc.exportState() });
  }

  receive(message: CrdtMessage): void {
    if (!message || message.from === this.selfId) return;
    // 收到任何消息都先把对方登记进表（空向量）：在它 ack 之前，
    // 水线会被拉到 0，谁也不敢回收。否则「连上但从不说话」的端等于隐身，
    // 我们会按自己的进度往下删，而它其实一条都没收到。
    if (this.acks.viewOf(message.from) === null) this.acks.report(message.from, {});
    // presence 走同一根通道但由 `presence.ts` 自己消费，文档内核不管
    if (message.kind === 'presence') return;
    // 进度上报：只更新水线表，不动文档
    if (message.kind === 'ack') {
      this.acks.report(message.from, message.vector);
      return;
    }
    if (message.kind === 'state-request') {
      this.broadcastState();
      return;
    }
    if (message.kind === 'state') {
      this.doc.importState(message.view);
      this.emit();
      return;
    }
    if (message.kind === 'ops') {
      // 事件溯源：收到的 op 入日志（幂等去重由 EventStore 负责）
      this.options.eventStore?.appendAll(message.ops, 'remote');
      // 先按「应用前的状态」算出对方插在哪两个兄弟之间，再应用——应用之后就分不出哪条是新的了
      const anchors: InsertAnchor[] = [];
      const now = Date.now();
      for (const op of message.ops) {
        if (op.kind !== 'node' || !op.place) continue;
        const around = this.doc.neighborsAround(op.place.parent, op.place.slot, op.place.ord);
        anchors.push({
          nodeId: op.id,
          parent: op.place.parent,
          slot: op.place.slot,
          lo: around.lo,
          hi: around.hi,
          at: now
        });
      }
      const applied = this.doc.applyAll(message.ops);
      if (anchors.length > 0) this.conflicts.noteRemote(message.from, anchors);
      if (applied > 0) this.emit();
    }
  }

  private emit(): void {
    this.applying += 1;
    try {
      this.options.apply(this.project);
    } finally {
      this.applying -= 1;
    }
  }
}

/** 进程内总线：测试与「同页两个编辑器」演示用；真实场景换成 WebSocket / BroadcastChannel */
export function createLocalCrdtTransport(): CrdtTransport & {
  connect(handler: (message: CrdtMessage) => void): void;
  readonly log: CrdtMessage[];
} {
  const handlers = new Set<(message: CrdtMessage) => void>();
  const log: CrdtMessage[] = [];
  return {
    log,
    send(message) {
      log.push(message);
      for (const handler of [...handlers]) handler(structuredClone(message));
    },
    subscribe(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    connect(handler) {
      handlers.add(handler);
    }
  };
}