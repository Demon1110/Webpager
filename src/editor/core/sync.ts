/**
 * 协作接缝（P10）：把「本地命令」和「远端命令」分开的中间层。
 *
 * ## 这不是 CRDT
 *
 * 本仓库的 patch 栈是**单机模型**：每个 `Patch` 带的是「这台机器上的路径 + 快照」，
 * 两台机器同时改同一棵子树时，后到的补丁会覆盖先到的，且无法自动合并。
 * 真正的多端并发编辑需要 CRDT（Yjs / Automerge）或带变换的 OT，
 * 那不是「加一个类」能解决的，需要把节点树换成可并发合并的数据结构 —— 属于另一次设计。
 *
 * 这一层只做**必要且诚实**的三件事，让宿主现在就能做「共享编辑但不同时改」的场景
 * （例如：一人编辑、其他人只读预览；或者轮流编辑）：
 *
 * 1. **出口**：本地提交的命令按 `{ from, seq }` 发出去；
 * 2. **入口**：收到远端命令后走 `apply` 应用，并**抑制回环**（应用时不再次广播）；
 * 3. **版本向量**：记录每个端已见到的 seq，发现缺口就上报 `onGap`（多半要整档重同步），
 *    不假装能自动修复。
 *
 * 端到端一致性依赖「同一时刻只有一个端在写」这个前提，文档与 ADR 里写明。
 */
import type { Command } from '../commands/patch';

export interface SyncMessage {
  kind: 'command';
  /** 发送端 id（宿主分配，通常是用户名或会话 id） */
  from: string;
  /** 该端单调递增的序号，从 1 开始 */
  seq: number;
  /** 发送时的版本向量：`{ peerId: 已见到的最大 seq }` */
  vector: Record<string, number>;
  /** 页面 id：patch 路径是页内路径，跨页应用需要它 */
  pageId: string;
  command: Command;
}

export interface SyncTransport {
  send(message: SyncMessage): void;
  subscribe(handler: (message: SyncMessage) => void): () => void;
}

export interface SyncBridgeOptions {
  selfId: string;
  transport: SyncTransport;
  /** 应用远端命令（宿主侧通常调 `editor.applyRemoteCommand`） */
  apply(command: Command, pageId: string): void;
  /** 发现序号缺口 / 版本向量落后：宿主应当整档重同步或提示 */
  onGap?(info: { from: string; expected: number; received: number }): void;
  /** 版本向量里对方领先于我们（说明我们漏了东西），同样交给宿主处理 */
  onBehind?(info: { peer: string; local: number; remote: number }): void;
}

export class SyncBridge {
  private readonly seen = new Map<string, number>();
  private localSeq = 0;
  /** >0 表示正在应用远端命令：此时本地产生的 change 不再往外发（防回环） */
  private applyingDepth = 0;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly options: SyncBridgeOptions) {}

  get selfId(): string {
    return this.options.selfId;
  }

  /** 当前版本向量（含自己的序号） */
  get vector(): Record<string, number> {
    return { ...Object.fromEntries(this.seen), [this.options.selfId]: this.localSeq };
  }

  /** 是否正在应用远端命令（宿主可用它避免在回放期间做重活） */
  get applying(): boolean {
    return this.applyingDepth > 0;
  }

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.options.transport.subscribe((message) => this.receive(message));
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /**
   * 本地提交后调用。`applyingDepth > 0` 时直接返回：远端命令应用过程中
   * 会再触发一次本地提交路径，那些不是「本地的改动」，发出去就会两头乒乓。
   */
  push(command: Command, pageId: string): void {
    if (this.applyingDepth > 0) return;
    this.localSeq += 1;
    this.options.transport.send({
      kind: 'command',
      from: this.options.selfId,
      seq: this.localSeq,
      vector: this.vector,
      pageId,
      command
    });
  }

  private receive(message: SyncMessage): void {
    if (!message || message.kind !== 'command') return;
    if (message.from === this.options.selfId) return; // 自己发的回环（部分总线会回显）

    const expected = (this.seen.get(message.from) ?? 0) + 1;
    if (message.seq > expected) {
      // 中间漏了消息：不尝试跳号应用，先告诉宿主（多半要拉一次整档）
      this.options.onGap?.({ from: message.from, expected, received: message.seq });
      return;
    }
    if (message.seq < expected) return; // 重复投递，忽略

    this.seen.set(message.from, message.seq);
    this.checkBehind(message);

    this.applyingDepth += 1;
    try {
      this.options.apply(message.command, message.pageId);
    } finally {
      this.applyingDepth -= 1;
    }
  }

  private checkBehind(message: SyncMessage): void {
    // 只看「对方眼里的我」：它记的我的 seq 比我自己的计数器还大，
    // 说明我这边丢过状态（例如刷新后没恢复本地草稿），必须整档重来
    const aboutMe = message.vector[this.options.selfId];
    if (typeof aboutMe === 'number' && aboutMe > this.localSeq) {
      this.options.onBehind?.({ peer: message.from, local: this.localSeq, remote: aboutMe });
    }
  }
}

/** 进程内总线：测试与「同页两个编辑器」演示用；真实场景换成 WebSocket / BroadcastChannel */
export function createLocalTransport(): SyncTransport & {
  connect(handler: (message: SyncMessage) => void): void;
  readonly log: SyncMessage[];
} {
  const handlers = new Set<(message: SyncMessage) => void>();
  const log: SyncMessage[] = [];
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