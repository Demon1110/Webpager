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
import { opsFromCommand } from './patchOps';
import { projectFromDoc, seedDocFromProject } from './projectSync';

export type CrdtMessage =
  | { kind: 'ops'; from: string; ops: CrdtOp[] }
  /** 全量对账：新端接入、或怀疑丢消息时用 */
  | { kind: 'state'; from: string; view: DocView }
  /** 请求对方把全量状态发过来 */
  | { kind: 'state-request'; from: string };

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
}

export class CrdtSync {
  readonly doc: CollabDoc;
  private unsubscribe: (() => void) | null = null;
  private applying = 0;
  /** 命令 id → 提交时的内核时钟（撤销的冲突基线） */
  private readonly baselines = new Map<string, number>();

  constructor(private readonly options: CrdtSyncOptions) {
    this.doc = new CollabDoc(options.selfId);
    seedDocFromProject(this.doc, options.project);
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

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.options.transport.subscribe((message) => this.receive(message));
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** 编辑器每次本地提交后调用（`EditorApp.attachCrdt` 会自动接上） */
  pushCommand(command: Command, pageId: string): void {
    // 远端回放期间产生的本地提交不再往外发（applyRemoteProject 走的是整体替换，一般不会有，
    // 但宿主可能在 merge 回调里顺手改东西，这里兜一层）
    if (this.applying > 0) return;
    // 记下「这条命令提交时内核的时钟」：撤销时拿它判断其后有没有别人动过同一节点
    this.baselines.set(command.id, this.doc.lamport);
    try {
      const ops = opsFromCommand(this.doc, this.project, pageId, command);
      if (ops.length === 0) return;
      this.options.transport.send({ kind: 'ops', from: this.selfId, ops });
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
      if (ops.length === 0) return { pushed: 0, skipped };
      this.options.transport.send({ kind: 'ops', from: this.selfId, ops });
      return { pushed: kept.length, skipped };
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
      const applied = this.doc.applyAll(message.ops);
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