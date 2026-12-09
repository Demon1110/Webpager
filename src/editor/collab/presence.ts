/**
 * Presence（在线状态 / 协同光标）：**另一条通道，与文档通道分开**。
 *
 * ## 为什么不能塞进 CRDT
 *
 * 光标位置是「此刻在哪」而不是「文档变成什么」：它每秒变几十次、丢了无所谓、也不需要
 * 收敛到某个一致值。塞进 `CollabDoc` 会污染 lamport 时钟（每条光标移动都把字段戳抬高，
 * 撤销的冲突基线全失效）。所以走同一条 transport，但用 `kind: 'presence'` 单独跑。
 *
 * 消息不定序、不重放、不做因果：后到的覆盖先到的（`at` 只用于展示「多久没动」）。
 *
 * ## 心跳与剔除
 *
 * 每条 presence 都带 `lastSeen`（本地接收时刻）。定时器每 `intervalMs` 发一次自己的状态
 * 当心跳；超过 `timeoutMs` 没动静的成员从列表里剔除——否则关掉标签页的人会永远挂在旁边。
 *
 * ## 默认实现的范围
 *
 * 只广播「选中哪个节点 + 显示名 + 颜色 + 模式」，不做像素级鼠标坐标（那需要画布
 * 坐标系映射与滚动同步，属于宿主自己的渲染层）。
 */
import type { CrdtMessage, CrdtTransport } from './bridge';

export interface PresenceState {
  /** 选中的节点 id（null = 没选中） */
  nodeId: string | null;
  label: string;
  /** 颜色：宿主不传就按 id 稳定散列出一个，保证同一人前后一致 */
  color: string;
  /** 编辑 / 只读，用于在协作者名片上显示 */
  mode?: string;
}

export interface Peer extends PresenceState {
  id: string;
  /** 本地收到这条状态的时间（ms），用来判断心跳是否过期 */
  lastSeen: number;
}

export interface PresenceOptions {
  selfId: string;
  transport: CrdtTransport;
  /** 显示名：默认就用 selfId */
  label?: string;
  color?: string;
  mode?: string;
  /** 心跳间隔（默认 3000ms） */
  intervalMs?: number;
  /** 多久没心跳算离线（默认 9000ms，要大于间隔的 2 倍） */
  timeoutMs?: number;
  /** 节流：光标移动最快多久发一次（默认 120ms） */
  throttleMs?: number;
}

/** 一组容易在深浅主题下都看清的颜色；同一个 id 永远得到同一个 */
const PALETTE = ['#0d9488', '#2563eb', '#9333ea', '#db2777', '#ea580c', '#0891b2', '#65a30d', '#b45309'];

export function colorFor(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

export class PresenceChannel {
  private readonly peers = new Map<string, Peer>();
  private readonly listeners = new Set<(peers: Peer[]) => void>();
  private unsubscribe: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private state: PresenceState;
  private lastSentAt = 0;
  private pendingSend: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: PresenceOptions) {
    this.state = {
      nodeId: null,
      label: options.label ?? options.selfId,
      color: options.color ?? colorFor(options.selfId),
      mode: options.mode
    };
  }

  get self(): PresenceState {
    return { ...this.state };
  }

  /** 当前在线的其他人（按 id 排序，渲染稳定） */
  list(): Peer[] {
    return [...this.peers.values()].sort((left, right) => (left.id < right.id ? -1 : 1));
  }

  get size(): number {
    return this.peers.size;
  }

  subscribe(listener: (peers: Peer[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.options.transport.subscribe((message) => this.receive(message));
    this.send(true);
    const interval = this.options.intervalMs ?? 3000;
    this.timer = setInterval(() => {
      this.prune();
      this.send(true);
    }, interval);
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.pendingSend) clearTimeout(this.pendingSend);
    this.pendingSend = null;
  }

  /** 更新自己的状态（选中节点变了、切了模式）；带节流，光标级高频调用也没问题 */
  setState(patch: Partial<PresenceState>, force = false): void {
    Object.assign(this.state, patch);
    if (force) {
      this.send(true);
      return;
    }
    const now = Date.now();
    const throttle = this.options.throttleMs ?? 120;
    const wait = Math.max(0, throttle - (now - this.lastSentAt));
    if (wait === 0) {
      this.send(true);
      return;
    }
    if (this.pendingSend) return;
    // 尾随补发：节流窗口内只保留最后一次状态，不发中间过程
    this.pendingSend = setTimeout(() => {
      this.pendingSend = null;
      this.send(true);
    }, wait);
  }

  /** 主动剔除过期成员（定时器之外，测试与「页面重新可见」时也能调） */
  prune(now = Date.now()): void {
    const timeout = this.options.timeoutMs ?? 9000;
    let changed = false;
    for (const [id, peer] of this.peers) {
      if (now - peer.lastSeen > timeout) {
        this.peers.delete(id);
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  /** 收到别人的 presence（`bridge.receive` 会把它转发过来） */
  receive(message: CrdtMessage): void {
    if (message.kind !== 'presence' || message.from === this.options.selfId) return;
    const raw = message.state as Partial<PresenceState> | null;
    if (!raw || typeof raw !== 'object') return;
    const before = this.peers.get(message.from);
    const peer: Peer = {
      nodeId: typeof raw.nodeId === 'string' ? raw.nodeId : null,
      label: typeof raw.label === 'string' && raw.label ? raw.label : message.from,
      color: typeof raw.color === 'string' && raw.color ? raw.color : colorFor(message.from),
      mode: typeof raw.mode === 'string' ? raw.mode : undefined,
      id: message.from,
      lastSeen: Date.now()
    };
    this.peers.set(message.from, peer);
    // 只有「新人加入 / 位置变了」才通知渲染，纯心跳不触发重绘
    if (!before || before.nodeId !== peer.nodeId || before.label !== peer.label) this.notify();
  }

  private send(force: boolean): void {
    if (!force && Date.now() - this.lastSentAt < (this.options.throttleMs ?? 120)) return;
    this.lastSentAt = Date.now();
    try {
      this.options.transport.send({ kind: 'presence', from: this.options.selfId, state: { ...this.state } });
    } catch {
      // presence 丢了无所谓：下一次心跳会补上，不报错也不重试
    }
  }

  private notify(): void {
    const list = this.list();
    for (const listener of this.listeners) listener(list);
  }
}