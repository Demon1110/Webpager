/**
 * 协作内核：一棵可合并的节点树（CRDT）。
 *
 * ## 为什么是这套形状
 *
 * 现有的 `Patch` 带的是「本机路径 + 快照」，两端同时改同一棵子树必然覆盖（见 `core/sync.ts` 的说明）。
 * 这里换成三件东西，每一件都只依赖「操作本身」，不依赖到达顺序：
 *
 * 1. **位置换成顺序键**（`order.ts`）：兄弟按 `(ord, id)` 排，插入只是「在两个键之间取一个键」，
 *    与先后无关，所以两端同时插到同一缝隙也不会错位（同 ord 时由 id 决定谁前谁后）。
 * 2. **字段各自 LWW**：每个字段（含 `attrs.x` / `props.x` / `inlineStyle.x`）是一个带 `(clock, replica)`
 *    戳的寄存器。A 改文字、B 改类名不会互相吃掉 —— 这是「按字段合并」而不是「按节点合并」。
 * 3. **删除是墓碑**：`alive = false` 也是一个 LWW 值，所以「删了又插回来」按时间戳决胜负，
 *    不会出现「先删后插的设备把节点弄丢」。
 *
 * ## 收敛性
 *
 * 所有合并都是「取 `(clock, replica)` 更大的那个」，这是个全序，且与调用顺序无关；
 * 顺序键的生成是纯函数。于是：**同一组操作，任意投递顺序、任意重复投递，`view()` 结果逐字节相同。**
 * 这条性质有单测直接验（`tests/collab-crdt.test.ts` 的收敛矩阵）。
 *
 * ## 不做什么
 *
 * ~~不做富文本的字符级合并~~ → **字符级合并已做**（`text.ts`）：文本节点的 `text` 字段仍是
 * 兜底（新建 / 导入时写一次），一旦有真实输入就改走「每个字符一个带 id 的节点」，
 * 两人在同一段落各敲各的会互相保留。仍不做：富文本标记（加粗等走元素语义）、
 * 撤销语义进 CRDT（撤销仍在命令栈，见 `bridge.ts` 的 `broadcastHistoryEntry`）、
 * 墓碑回收（删除只标墓碑，体积随编辑量增长）。
 */
import { TextRegister, type TextChar, type TextSnapshot } from './text';
import { covers, type VersionVector } from './watermark';

export interface Stamp {
  /** Lamport 计数：本地每写一次 +1，收到更大的就对齐上去 */
  clock: number;
  /** 端 id，clock 相同时用它决胜负，保证全序 */
  replica: string;
}

export interface Place {
  /** 父节点 id；`ROOT` 表示文档根（页面列表） */
  parent: string;
  /** 父节点里的哪个列表：`children` 或某个插槽名；页面用 `pages` */
  slot: string;
  /** 顺序键，见 `order.ts` */
  ord: string;
}

export type CrdtOp =
  | {
      kind: 'node';
      id: string;
      stamp: Stamp;
      place?: Place;
      /** 字段增量：只带改到的键，值可以是任意可 JSON 化数据 */
      fields?: Record<string, unknown>;
      /** false = 墓碑；true = 复活 */
      alive?: boolean;
    }
  | { kind: 'meta'; key: string; stamp: Stamp; value: unknown }
  /** 字符级文本改动：只对文本节点有意义，走 `text.ts` 的 RGA，不碰字段寄存器 */
  | { kind: 'text'; nodeId: string; stamp: Stamp; inserts?: TextChar[]; deletes?: string[] };

interface Lww<T> {
  value: T;
  stamp: Stamp;
}

interface NodeRecord {
  id: string;
  place: Lww<Place> | null;
  fields: Map<string, Lww<unknown>>;
  alive: Lww<boolean>;
  /** 文本节点的字符寄存器；没有它时投影回落到 `fields.text`（新建 / 导入时那一次写入） */
  text?: TextRegister;
}

export interface NodeView {
  id: string;
  place: Place | null;
  fields: Record<string, unknown>;
  alive: boolean;
  /** 文本节点的完整字符状态（全量对账用，不然新端接入会丢字符 id） */
  text?: TextSnapshot;
}

export interface DocView {
  nodes: NodeView[];
  meta: Record<string, unknown>;
}

/** 一次 `apply` 造成的变更（增量投影靠它判断哪些子树脏了） */
export interface DocChange {
  /** 字段/位置/存活状态发生变化的节点 id */
  ids: string[];
  /** 位置变化时**旧父节点**的 id：移动/删除后旧父的 children 数组也要重建 */
  formerParents: string[];
  /** 文档级字段是否有变化 */
  meta: boolean;
}

export const ROOT = 'ROOT';

/** 全序比较：clock 大者新；同 clock 时 replica 字典序大者新 */
export function stampNewer(left: Stamp, right: Stamp | undefined | null): boolean {
  if (!right) return true;
  if (left.clock !== right.clock) return left.clock > right.clock;
  return left.replica > right.replica;
}

function ensureRecord(nodes: Map<string, NodeRecord>, id: string): NodeRecord {
  let record = nodes.get(id);
  if (!record) {
    record = { id, place: null, fields: new Map(), alive: { value: true, stamp: { clock: 0, replica: '' } } };
    nodes.set(id, record);
  }
  return record;
}

export class CollabDoc {
  private clock = 0;
  private readonly nodes = new Map<string, NodeRecord>();
  private readonly meta = new Map<string, Lww<unknown>>();
  /** 已应用操作的指纹，用于「重复投递直接丢弃」的快速判断（正确性不依赖它） */
  private readonly seen = new Set<string>();
  /**
   * 父 → 槽位 → 子 id 的反向索引。
   *
   * 没有它时 `childrenOf` 每次都要遍历全表：重建一棵 N 节点的工程就是 O(N²)，
   * 几十万节点的工程光「按父找子」就能卡住主线程。索引只在 `place` 真的变化时维护，
   * 且**不参与正确性判断**——`childrenOf` 仍会按 `place` 复核一次，索引坏了只会变慢不会出错。
   */
  private readonly childIndex = new Map<string, Map<string, Set<string>>>();
  private readonly listeners = new Set<(change: DocChange) => void>();
  /**
   * 版本向量：`{replica → 见过的最大 clock}`。
   *
   * 与标量 `clock` 并行维护，理由见 `watermark.ts` 开头：标量只能回答「我抬到多高」，
   * 回答不了「我见过谁的第几号」。回收（compact）需要后者，否则会把别人还没收到的
   * 字符当垃圾删掉，之后那条 op 一到就引用空指针。
   */
  private readonly progress: VersionVector = {};

  constructor(readonly replica: string) {
    if (!replica) throw new Error('CollabDoc: replica 不能为空（它参与 LWW 决胜）');
  }

  /** 订阅变更（增量投影用）。返回取消订阅函数 */
  subscribe(listener: (change: DocChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 当前订阅者数量（诊断用：临时投影器必须成对 `dispose()`，否则这里会一直涨） */
  get subscriberCount(): number {
    return this.listeners.size;
  }

  /** 本地写操作要用的戳：本地时钟 +1 */
  stamp(): Stamp {
    this.clock += 1;
    this.progress[this.replica] = this.clock;
    return { clock: this.clock, replica: this.replica };
  }

  /** 收到远端戳后把本地时钟抬到不低于它，并把该端的进度记进向量 */
  observe(stamp: Stamp): void {
    if (stamp.clock > this.clock) this.clock = stamp.clock;
    if (stamp.clock > (this.progress[stamp.replica] ?? 0)) this.progress[stamp.replica] = stamp.clock;
  }

  get lamport(): number {
    return this.clock;
  }

  /**
   * 本端见过的一切操作，按 replica 汇总成版本向量。
   *
   * 这是「我确认到哪」的证据，用于算水线（`watermark.ts`）：各端交换它，
   * 逐分量取最小就是「所有人都确认过」的前缀。返回快照，改它不会影响内核。
   */
  vector(): VersionVector {
    return { ...this.progress };
  }

  // ---------- 本地写入（返回 op，调用方拿去广播） ----------

  putNode(
    id: string,
    input: { place?: Place; fields?: Record<string, unknown>; alive?: boolean }
  ): CrdtOp {
    const op: CrdtOp = { kind: 'node', id, stamp: this.stamp() };
    if (input.place) op.place = input.place;
    if (input.fields && Object.keys(input.fields).length > 0) op.fields = input.fields;
    // true 也要带上：复活是显式写 alive=true，不能靠「没写」隐式表达
    if (typeof input.alive === 'boolean') op.alive = input.alive;
    this.apply(op);
    return op;
  }

  deleteNode(id: string): CrdtOp {
    const op: CrdtOp = { kind: 'node', id, stamp: this.stamp(), alive: false };
    this.apply(op);
    return op;
  }

  putMeta(key: string, value: unknown): CrdtOp {
    const op: CrdtOp = { kind: 'meta', key, stamp: this.stamp(), value };
    this.apply(op);
    return op;
  }

  /**
   * 本地设置某个文本节点的整段文字，返回最小字符 delta。
   *
   * 第一次编辑时按「节点 id + 下标」把现有文字种成种子：两端对同一段旧文字会得到同一批 id，
   * 合并时不会重复。文字没变则返回 null（调用方不必广播）。
   */
  setText(id: string, text: string): CrdtOp | null {
    const record = ensureRecord(this.nodes, id);
    if (!record.text) {
      record.text = TextRegister.seeded(id, String(record.fields.get('text')?.value ?? ''));
    }
    const delta = record.text.diff(text, () => this.stamp());
    if (delta.inserts.length === 0 && delta.deletes.length === 0) return null;
    const op: CrdtOp = { kind: 'text', nodeId: id, stamp: { clock: this.clock, replica: this.replica } };
    if (delta.inserts.length > 0) op.inserts = delta.inserts;
    if (delta.deletes.length > 0) op.deletes = delta.deletes;
    this.apply(op);
    return op;
  }

  /** 文本节点当前的物化文字；没有字符寄存器时返回 null（调用方回落到字段） */
  textOf(id: string): string | null {
    return this.nodes.get(id)?.text?.text() ?? null;
  }

  /** 别人在这个文本节点上活动到的最大时钟；0 表示只有我自己动过 */
  foreignTextClock(id: string, selfId: string): number {
    return this.nodes.get(id)?.text?.foreignClock(selfId) ?? 0;
  }

  // ---------- 合并远端 ----------

  /** 返回是否真的改变了状态（幂等：重复投递第二次返回 false） */
  apply(op: CrdtOp): boolean {
    if (!op || typeof op !== 'object') return false;
    this.observe(op.stamp);
    const fingerprint = opFingerprint(op);
    if (this.seen.has(fingerprint)) return false;
    this.seen.add(fingerprint);

    if (op.kind === 'meta') {
      const current = this.meta.get(op.key);
      if (!stampNewer(op.stamp, current?.stamp)) return false;
      this.meta.set(op.key, { value: op.value, stamp: op.stamp });
      this.emit({ ids: [], formerParents: [], meta: true });
      return true;
    }

    if (op.kind === 'text') {
      const record = ensureRecord(this.nodes, op.nodeId);
      // 远端先到：没有字符寄存器时按节点 id + 下标把字段里的既有文字种成种子，
      // 与本地 `setText` 用的是同一套 id，所以两端的「旧字」是同一批字符
      if (!record.text) {
        record.text = TextRegister.seeded(op.nodeId, String(record.fields.get('text')?.value ?? ''));
      }
      const changed = record.text.apply({ inserts: op.inserts, deletes: op.deletes });
      if (changed) this.emit({ ids: [op.nodeId], formerParents: [], meta: false });
      return changed;
    }

    const record = ensureRecord(this.nodes, op.id);
    let changed = false;
    const formerParents: string[] = [];
    if (op.place && stampNewer(op.stamp, record.place?.stamp)) {
      const old = record.place?.value;
      if (old) {
        this.unindex(op.id, old);
        if (old.parent !== op.place.parent || old.slot !== op.place.slot) formerParents.push(old.parent);
      }
      record.place = { value: op.place, stamp: op.stamp };
      this.index(op.id, op.place);
      changed = true;
    }
    if (op.fields) {
      for (const [key, value] of Object.entries(op.fields)) {
        const current = record.fields.get(key);
        if (!stampNewer(op.stamp, current?.stamp)) continue;
        record.fields.set(key, { value, stamp: op.stamp });
        changed = true;
      }
    }
    if (typeof op.alive === 'boolean' && stampNewer(op.stamp, record.alive.stamp)) {
      record.alive = { value: op.alive, stamp: op.stamp };
      changed = true;
    }
    if (changed) this.emit({ ids: [op.id], formerParents, meta: false });
    return changed;
  }

  private emit(change: DocChange): void {
    for (const listener of this.listeners) listener(change);
  }

  private index(id: string, place: Place): void {
    let slots = this.childIndex.get(place.parent);
    if (!slots) {
      slots = new Map();
      this.childIndex.set(place.parent, slots);
    }
    let bucket = slots.get(place.slot);
    if (!bucket) {
      bucket = new Set();
      slots.set(place.slot, bucket);
    }
    bucket.add(id);
  }

  private unindex(id: string, place: Place): void {
    const bucket = this.childIndex.get(place.parent)?.get(place.slot);
    bucket?.delete(id);
  }

  /** 应用一批，返回真正生效的条数 */
  applyAll(ops: CrdtOp[]): number {
    let applied = 0;
    for (const op of ops) if (this.apply(op)) applied += 1;
    return applied;
  }

  // ---------- 读 ----------

  has(id: string): boolean {
    return this.nodes.has(id);
  }

  isAlive(id: string): boolean {
    const record = this.nodes.get(id);
    if (!record) return false;
    // 没写过的节点按「活着」处理；真正删除一定会写 alive=false 且盖过旧戳
    return record.alive.value !== false;
  }

  placeOf(id: string): Place | null {
    return this.nodes.get(id)?.place?.value ?? null;
  }

  fieldsOf(id: string): Record<string, unknown> {
    const record = this.nodes.get(id);
    if (!record) return {};
    const out: Record<string, unknown> = {};
    for (const [key, entry] of record.fields) out[key] = entry.value;
    return out;
  }

  /**
   * 每个字段最后一次是谁写的、什么时候写的。
   *
   * 协作撤销用它判断「我这一步之后，有没有别人改过同一个节点」——有就跳过这一条，
   * 而不是把别人的改动覆盖回我的旧值（那等于撤销把别人的活干掉）。
   */
  fieldStampsOf(id: string): Record<string, Stamp> {
    const record = this.nodes.get(id);
    if (!record) return {};
    const out: Record<string, Stamp> = {};
    for (const [key, entry] of record.fields) out[key] = entry.stamp;
    return out;
  }

  /** 某个列表下的直接子节点，按 `(ord, id)` 排好；墓碑被过滤 */
  childrenOf(parent: string, slot: string): NodeView[] {
    const out: NodeView[] = [];
    const bucket = this.childIndex.get(parent)?.get(slot);
    if (bucket) {
      for (const id of bucket) {
        const record = this.nodes.get(id);
        if (!record || record.alive.value === false) continue;
        const place = record.place?.value;
        // 拿 place 复核一次：索引只做加速，判断仍以 place 为准
        if (!place || place.parent !== parent || place.slot !== slot) continue;
        out.push({ id, place, fields: this.fieldsOf(id), alive: true });
      }
    }
    out.sort((left, right) => {
      const lo = left.place?.ord ?? '';
      const ro = right.place?.ord ?? '';
      if (lo !== ro) return lo < ro ? -1 : 1;
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
    return out;
  }

  /**
   * 某个顺序键两侧的邻居键（不含自己）。
   *
   * 冲突检测的锚点对：两端都从「同两个兄弟之间」插入时，这组 `(lo, hi)` 相同——
   * 比最终 `ord` 稳定得多（`ordBetween` 是纯函数，但两端看到的前后邻居往往不同）。
   */
  neighborsAround(parent: string, slot: string, ord: string): { lo: string | null; hi: string | null } {
    let lo: string | null = null;
    let hi: string | null = null;
    for (const view of this.childrenOf(parent, slot)) {
      const other = view.place?.ord;
      if (!other || other === ord) continue;
      if (other < ord && (lo === null || other > lo)) lo = other;
      if (other > ord && (hi === null || other < hi)) hi = other;
    }
    return { lo, hi };
  }

  /** 当前全量视图。节点按 id 排序，保证「同一组操作 → 同一个视图」可逐字节比较 */
  view(): DocView {
    const nodes: NodeView[] = [...this.nodes.keys()]
      .sort()
      .map((id) => {
        const record = this.nodes.get(id);
        const view: NodeView = {
          id,
          place: this.placeOf(id),
          fields: this.fieldsOf(id),
          alive: this.isAlive(id)
        };
        // 文本节点带上字符状态：全量对账时新端要拿到字符 id，否则它会按「旧文字」重新种一遍
        if (record?.text) view.text = record.text.snapshot();
        return view;
      });
    const meta: Record<string, unknown> = {};
    for (const key of [...this.meta.keys()].sort()) meta[key] = this.meta.get(key)!.value;
    return { nodes, meta };
  }

  /** 文档级字段（键排序，便于逐字节比较） */
  metaAll(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of [...this.meta.keys()].sort()) out[key] = this.meta.get(key)!.value;
    return out;
  }

  /** 体积诊断：compact 前后对比用 */
  stats(): { nodes: number; tombstones: number; chars: number; charTombstones: number } {
    let tombstones = 0;
    let chars = 0;
    let charTombstones = 0;
    for (const record of this.nodes.values()) {
      if (record.alive.value === false) tombstones += 1;
      if (record.text) {
        chars += record.text.size;
        charTombstones += record.text.tombstoneCount;
      }
    }
    return { nodes: this.nodes.size, tombstones, chars, charTombstones };
  }

  /**
   * 回收墓碑（compact）：把「删掉之后又没人需要」的节点与字符真正丢掉，返回删了多少。
   *
   * `upto` 是**水位线**，两种写法：
   *
   * - **版本向量**（推荐，多端）：`{replica → clock}`，表示「每个 replica 从 1 到该 clock
   *   的操作，所有副本都确认过了」。用 `WatermarkTracker.watermark()` 算出来再传进来。
   *   判断按 `(replica, clock)` 落在矩阵里比，不比大小——两个端各自的 12 号 op 毫无关系。
   * - 标量（单机 / 全部对过账）：`clock ≤ upto` 即安全，`Infinity` = 「我是唯一副本」。
   *
   * 传空向量 `{}` 等于什么都不回收：算不出水线时宁可不回收，也别删掉别人还没收到的字符。
   * 回收之后再收到那个区间的旧 op 不会有副作用
   * （重复投递幂等），但**引用已回收节点的 later op 会挂空**——这就是水位线的意义。
   *
   * 不删的两类节点：`alive=false` 但时钟晚于水位线的；以及**被移动出去的后代**——
 * 后者在移动时已经从旧父的子索引里摘掉了，所以按子索引递归不会误伤。
   */
  compact(upto: number | VersionVector = Number.POSITIVE_INFINITY): { nodes: number; chars: number } {
    // 向量按「矩阵」比：stamp 的 (replica, clock) 都要被水线覆盖；标量退化成比大小
    const safe = (stamp: Stamp): boolean =>
      typeof upto === 'number' ? stamp.clock <= upto : covers(upto, stamp);
    let chars = 0;
    const garbage = new Set<string>();
    for (const [id, record] of this.nodes) {
      if (record.text) chars += record.text.compact(upto);
      if (record.alive.value !== false) continue;
      if (!safe(record.alive.stamp)) continue;
      this.collectGarbage(id, garbage);
    }
    for (const id of garbage) {
      const record = this.nodes.get(id);
      if (record?.place) this.unindex(id, record.place.value);
      this.nodes.delete(id);
    }
    if (garbage.size > 0) this.emit({ ids: [], formerParents: [], meta: false });
    return { nodes: garbage.size, chars };
  }

  /**
   * 把「墓碑节点 + 它的整棵子树」标成垃圾。
   *
   * 子树里那些「自己还活着」的节点也是垃圾：父节点不可达，投影根本走不到它们。
   * 之后如果撤销删除把父节点复活，`writeSubtree` 会连着子树一起重写回来（id 不变），
   * 所以丢掉的只是「看不见的那部分内存」。
   */
  private collectGarbage(id: string, garbage: Set<string>): void {
    if (garbage.has(id)) return;
    garbage.add(id);
    const slots = this.childIndex.get(id);
    if (!slots) return;
    for (const bucket of slots.values()) {
      for (const child of bucket) this.collectGarbage(child, garbage);
    }
  }

  /** 全量状态导出（新端接入时用它建初始状态；比逐条 op 简单，代价是体积） */
  exportState(): DocView {
    return this.view();
  }

  /** 用别人的全量视图初始化自己（只在两端「同一基线」时调用） */
  importState(view: DocView, stamp: Stamp = this.stamp()): void {
    for (const node of view.nodes) {
      const place = node.place ?? undefined;
      this.apply({
        kind: 'node',
        id: node.id,
        stamp,
        ...(place ? { place } : {}),
        fields: node.fields,
        alive: node.alive
      });
      // 字符状态单独合并：它是 op 流而不是字段寄存器，用 node op 带不过来
      if (node.text) {
        const record = ensureRecord(this.nodes, node.id);
        if (!record.text) record.text = new TextRegister();
        record.text.import(node.text);
      }
    }
    for (const [key, value] of Object.entries(view.meta)) {
      this.apply({ kind: 'meta', key, stamp, value });
    }
  }
}

/** op 指纹：同一操作重复投递时能立刻丢掉（内容相同即同一条） */
function opFingerprint(op: CrdtOp): string {
  if (op.kind === 'meta') return `m|${op.key}|${op.stamp.clock}|${op.stamp.replica}`;
  if (op.kind === 'text') {
    const ins = (op.inserts ?? []).map((char) => char.id).join(',');
    const del = (op.deletes ?? []).join(',');
    return `t|${op.nodeId}|${op.stamp.clock}|${op.stamp.replica}|${ins}|${del}`;
  }
  return `n|${op.id}|${op.stamp.clock}|${op.stamp.replica}|${op.alive ?? ''}`;
}