/**
 * 字符级文本 CRDT（RGA 变体）。
 *
 * ## 为什么不能只给 `text` 一个 LWW
 *
 * `text` 现在是字段级 LWW 寄存器：两人在同一段落里各敲一个字，后到者的整段覆盖前者，
 * 表现是「对方刚打的字突然消失」。要做字符级合并，就得知道「每个字是谁、在哪插入的」，
 * 所以这里给文本节点单独一套结构：**每个字符一个带 id 的节点，插入时记录左邻居 id**。
 *
 * ## 结构
 *
 * 一条链 + 若干分叉：字符 `c` 记录 `origin`（插入那一刻的左邻居 id，null = 段首）。
 * 同一 `origin` 下可以有多个字符（两端同时在同一位置插入），按 `(clock, replica, seq)` 排序，
 * 于是「谁先谁后」不依赖到达顺序。物化时从段首做深度优先遍历，跳过得墓碑字符。
 *
 * ## 种子（seed）为什么用「节点 id + 下标」
 *
 * 两端各自拿同一段初始文字建种子时必须产出**完全相同**的 id，否则合并时会互相把对方的字
 * 当成新字符，文本重复一遍。用 `${nodeId}#${i}` + 空戳（clock 0）做种子 id：内容与位置决定 id，
 * 两端天然一致，且排在所有真实输入之前（不会跑到并发插入后面去）。
 *
 * ## 不做什么
 *
 * 不分段（一个文本节点 = 一条文本，段落是元素节点）、不做富文本标记（加粗这类是元素语义）、
 * 不做墓碑回收（与 `doc.ts` 保持同一策略：删除只标墓碑，体积随编辑量增长，换实现简单）。
 */
import type { Stamp } from './doc';
import { covers, type VersionVector } from './watermark';

export interface TextChar {
  /** 全局唯一：种子是 `${nodeId}#${i}`，真实输入是 `${clock}:${replica}:${seq}` */
  id: string;
  ch: string;
  /** 插入时的左邻居 id；null = 段首 */
  after: string | null;
  /** 排序与合并用；种子恒为 `{clock: 0, replica: ''}` */
  clock: number;
  replica: string;
  seq: number;
}

export interface TextDelta {
  inserts: TextChar[];
  /** 被删除的字符 id（墓碑，晚到的插入也会立刻被这条覆盖） */
  deletes: string[];
}

export interface TextSnapshot {
  chars: TextChar[];
  deleted: string[];
}

/** 同一 origin 下的先后：clock → replica → seq（升序，仅用于快照比对） */
function compareChar(left: TextChar, right: TextChar): number {
  if (left.clock !== right.clock) return left.clock - right.clock;
  if (left.replica !== right.replica) return left.replica < right.replica ? -1 : 1;
  return left.seq - right.seq;
}

export class TextRegister {
  private readonly chars = new Map<string, TextChar>();
  /** origin → 子字符 id（已排序）；用空串代表段首，省一个 null 分支 */
  private readonly children = new Map<string, string[]>();
  private readonly deleted = new Set<string>();
  /** 物化结果缓存：读远多于写（每次投影都要 text），没变就不重算 */
  private cached: string | null = null;

  /** 以一段既有文字建种子；同一 `nodeId` + 同一内容多次调用结果相同（幂等） */
  static seeded(nodeId: string, text: string): TextRegister {
    const register = new TextRegister();
    register.seed(nodeId, text);
    return register;
  }

  seed(nodeId: string, text: string): void {
    // 种子字符全部挂在段首、靠 `seq` 定序（负数，越靠前越小）：不能串成链。
    // 链式种子里每个字符都是上一个的子节点，物化时「早先兄弟的整棵子树」会先被走完，
    // 于是「插到第 1 个字符后面」的文字会落到整段末尾（实测 "abXYef" 变成 "abefXY"）。
    for (let index = 0; index < text.length; index += 1) {
      this.insert({
        id: `${nodeId}#${index}`,
        ch: text[index],
        after: null,
        clock: 0,
        replica: '',
        seq: -index
      });
    }
  }

  /** 已删除但还没收到插入的字符也会记墓碑：晚到的插入直接生效为「已删除」 */
  get size(): number {
    return this.chars.size;
  }

  isEmpty(): boolean {
    return this.chars.size === 0;
  }

  /** 物化：从段首深度优先走一遍，跳过墓碑 */
  text(): string {
    if (this.cached !== null) return this.cached;
    let out = '';
    const walk = (origin: string): void => {
      for (const id of this.children.get(origin) ?? []) {
        const char = this.chars.get(id);
        if (!char) continue;
        if (!this.deleted.has(id)) out += char.ch;
        // 即使自己已删，子字符也还要走：它们是别人插在我后面的内容
        walk(id);
      }
    };
    walk('');
    this.cached = out;
    return out;
  }

  /**
   * 把整段文字改成 `target`，返回最小改动（公共前缀 / 后缀之外的部分）。
   *
   * 这是「本地编辑器只想给一个最终字符串」和「CRDT 只认字符 op」之间的适配：
   * 用户删了中间两个字，这里只产生两个 delete + 一个 insert，而不是整段重写——
   * 整段重写会让并发编辑全部撞在同一个位置，字符级合成就白做了。
   */
  diff(target: string, nextStamp: () => Stamp): TextDelta {
    const live = this.liveChars();
    const current = live.map((char) => char.ch).join('');
    if (current === target) return { inserts: [], deletes: [] };

    let prefix = 0;
    const max = Math.min(current.length, target.length);
    while (prefix < max && current[prefix] === target[prefix]) prefix += 1;
    let suffix = 0;
    while (
      suffix < Math.min(current.length, target.length) - prefix &&
      current[current.length - 1 - suffix] === target[target.length - 1 - suffix]
    ) {
      suffix += 1;
    }

    const deletes = live.slice(prefix, current.length - suffix).map((char) => char.id);
    const inserts: TextChar[] = [];
    let after = prefix > 0 ? live[prefix - 1].id : null;
    for (let index = prefix; index < target.length - suffix; index += 1) {
      const stamp = nextStamp();
      const char: TextChar = {
        id: `${stamp.clock}:${stamp.replica}:${index}`,
        ch: target[index],
        after,
        clock: stamp.clock,
        replica: stamp.replica,
        seq: index
      };
      inserts.push(char);
      after = char.id;
    }
    return { inserts, deletes };
  }

  /** 合并远端（或本地）改动；返回是否真的变了 */
  apply(delta: { inserts?: TextChar[]; deletes?: string[] }): boolean {
    let changed = false;
    for (const char of delta.inserts ?? []) {
      if (this.insert(char)) changed = true;
    }
    for (const id of delta.deletes ?? []) {
      if (!this.deleted.has(id)) {
        this.deleted.add(id);
        // 只删没插入过的也算变化：后面那个插入到达时要立刻表现为已删
        changed = true;
      }
    }
    if (changed) this.cached = null;
    return changed;
  }

  /** 别人（`exceptReplica` 之外）在这个文本上活动过的最大时钟——协作撤销据此判断「有没有被后改」 */
  foreignClock(exceptReplica: string): number {
    let max = 0;
    for (const char of this.chars.values()) {
      if (char.replica !== exceptReplica && char.clock > max) max = char.clock;
    }
    return max;
  }

  /** 已删字符数（诊断 / compact 前后对比用） */
  get tombstoneCount(): number {
    let count = 0;
    for (const id of this.chars.keys()) if (this.deleted.has(id)) count += 1;
    return count;
  }

  /**
   * 回收墓碑字符（compact）。
   *
   * 只删**同时满足**两条的字符：已经删掉、且时钟不晚于 `upto`（调用方保证「所有副本都见过这条删除」）。
   * 另外两类别动：
   * - 活字的左邻居（`after` 指向它）：留着当锚点，否则后到的并发插入无处可挂，会落到段首或段尾；
   * - 晚于 `upto` 的删除：别的副本可能还没收到，删了再收到插入就会「复活」一个字。
   *
   * 返回真正删掉的字符数。
   */
  compact(upto: number | VersionVector = Number.POSITIVE_INFINITY): number {
    // 字符自带 (clock, replica)，可以直接落进水线矩阵；标量退化成比 clock
    const safe = (char: TextChar): boolean =>
      typeof upto === 'number' ? char.clock <= upto : covers(upto, { clock: char.clock, replica: char.replica });
    const keep = new Set<string>();
    for (const [id] of this.chars) if (!this.deleted.has(id)) keep.add(id);
    // 锚点闭包：活字引用的左邻居必须留着（沿 origin 链一直往上）
    let frontier = [...keep];
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const id of frontier) {
        const origin = this.chars.get(id)?.after;
        if (origin && !keep.has(origin) && this.chars.has(origin)) {
          keep.add(origin);
          next.push(origin);
        }
      }
      frontier = next;
    }

    let removed = 0;
    for (const [id, char] of [...this.chars]) {
      if (keep.has(id) || !safe(char)) continue;
      this.chars.delete(id);
      this.deleted.delete(id);
      removed += 1;
    }
    if (removed === 0) return 0;
    // 索引整表重建：删掉的字符可能还挂在 children 里（比逐个摘更不容易出错）
    this.children.clear();
    for (const char of this.chars.values()) {
      const origin = char.after ?? '';
      const bucket = this.children.get(origin) ?? [];
      bucket.push(char.id);
      this.children.set(origin, bucket);
    }
    for (const bucket of this.children.values()) {
      bucket.sort((left, right) => compareChar(this.chars.get(right)!, this.chars.get(left)!));
    }
    this.cached = null;
    return removed;
  }

  snapshot(): TextSnapshot {
    return {
      chars: [...this.chars.values()].sort(compareChar),
      deleted: [...this.deleted].sort()
    };
  }

  import(snapshot: TextSnapshot): boolean {
    return this.apply({ inserts: snapshot.chars, deletes: snapshot.deleted });
  }

  /** 插入一个字符；同 id 重复插入直接忽略（幂等，乱序/重复投递的前提） */
  private insert(char: TextChar): boolean {
    if (this.chars.has(char.id)) return false;
    this.chars.set(char.id, char);
    const origin = char.after ?? '';
    const bucket = this.children.get(origin) ?? [];
    // 同级**倒序**排列（新的在前）：RGA 里「插在 X 后面」要排到 X 原有的后续内容之前，
    // 否则插到段首的字会跑到段尾。倒序对并发插入也是确定性的（id 大的在前），两端一致。
    let at = bucket.length;
    while (at > 0 && compareChar(this.chars.get(bucket[at - 1])!, char) < 0) at -= 1;
    bucket.splice(at, 0, char.id);
    this.children.set(origin, bucket);
    this.cached = null;
    return true;
  }

  /** 深度优先物化顺序（含墓碑，`text()` 只用来读） */
  private liveChars(): TextChar[] {
    const out: TextChar[] = [];
    const walk = (origin: string): void => {
      for (const id of this.children.get(origin) ?? []) {
        const char = this.chars.get(id);
        if (!char) continue;
        if (!this.deleted.has(id)) out.push(char);
        walk(id);
      }
    };
    walk('');
    return out;
  }
}