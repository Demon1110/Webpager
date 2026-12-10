/**
 * 撤销 / 重做栈：只负责「哪一步、能不能合、倒着怎么走」。
 *
 * 从 `EditorApp` 里抽出来的原因：原来这套逻辑散在 `commit / commitSnapshot /
 * commitTheme / undo / redo` 五处，每处各写一遍 `push` + `future = []`。
 * 现在入口只有一个 `record()`，合并规则只有一个 `recordNodeCommand()`。
 *
 * 栈本身不认识工程数据，也不认识 DOM：条目怎么应用由调用方决定，
 * 这样历史机制可以脱离编辑器单测（见 `tests/kernel.test.ts`）。
 */
import { applyCommand, undoCommand, type Command } from '../commands/patch';
import type { SiteTheme } from '../model/theme';
import type { NavItem, Page, Project, SiteMeta } from '../model/types';

/** 撤销栈条目。`mergeKey` + `at` 用于把连续同类操作合成一步（见 `commit` 的 mergeWindowMs） */
export type HistoryEntry =
  | { kind: 'node'; pageId: string; command: Command; inverse: Command; mergeKey?: string; at?: number }
  | { kind: 'nav'; before: NavItem[]; after: NavItem[] }
  | { kind: 'pages'; before: Page[]; after: Page[] }
  | { kind: 'theme'; before: SiteTheme; after: SiteTheme }
  | { kind: 'site'; before: { name: string; site?: SiteMeta }; after: { name: string; site?: SiteMeta } }
  /**
   * 事务折叠：把一段操作合成一步。与 `mergeKey` 的区别是**跨类型**——
   * 事务里可以先改节点、再改主题、再调页面，撤销时整体回退。
   * 不存整树快照，所以记忆体成本与操作数成正比，与工程大小无关。
   */
  | { kind: 'compound'; label: string; entries: HistoryEntry[] };

/** 一次节点命令的入栈参数 */
export interface NodeCommandInput {
  pageId: string;
  command: Command;
  inverse: Command;
  /** 同 key 且在窗口内可合并成一步，例如 `css:<nodeId>:<prop>` */
  mergeKey?: string;
  /** 提交时刻（ms）；缺省取 `Date.now()` */
  at?: number;
  /** 合并窗口（ms），默认 1200 */
  withinMs?: number;
}

export class HistoryStack {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  /** 事务嵌套深度；>0 时新条目先进 `pending`，不直接入栈 */
  private txDepth = 0;
  private pending: HistoryEntry[] | null = null;
  private pendingLabel = '';

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoDepth(): number {
    return this.past.length;
  }

  get redoDepth(): number {
    return this.future.length;
  }

  /** 最近一步（合并判定用） */
  get last(): HistoryEntry | undefined {
    return this.past.at(-1);
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.pending = null;
    this.txDepth = 0;
    this.pendingLabel = '';
  }

  /**
   * 开一个事务：期间的 `record` 全部暂存，`endTransaction` 时折叠成一步。
   *
   * 嵌套安全：只有最外层的那次才真正开/合，内层的 `label` 被忽略
   * （一段操作对外只有一个名字，用最外层调用方给的那个）。
   */
  beginTransaction(label: string): void {
    this.txDepth += 1;
    if (this.txDepth > 1) return;
    this.pending = [];
    this.pendingLabel = label;
  }

  /**
   * 结束事务：0 步 → 什么都不记；1 步 → 原样入栈（不包一层 compound，省得栈里多一层壳）；
   * 多步 → 合并成一条 `compound`。调用方忘了配对也不会漏条目：`undo/redo` 会先收口。
   */
  endTransaction(): void {
    if (this.txDepth === 0) return;
    this.txDepth -= 1;
    if (this.txDepth > 0) return;
    const entries = this.pending ?? [];
    const label = this.pendingLabel;
    this.pending = null;
    this.pendingLabel = '';
    if (entries.length === 0) return;
    if (entries.length === 1) {
      this.record(entries[0]);
      return;
    }
    this.record({ kind: 'compound', label, entries });
  }

  /** 事务进行到哪一步（调试 / 断言用） */
  get transactionDepth(): number {
    return this.txDepth;
  }

  /** 记一步并清空重做栈：产生新分支后，原来的「未来」就作废了 */
  record(entry: HistoryEntry): void {
    if (this.pending) {
      this.pending.push(entry);
      return;
    }
    this.past.push(entry);
    this.future = [];
  }

  /**
   * 节点命令入栈：命中合并条件时**正向追加、逆向前插**，
   * 撤销时先还原后一次改动，顺序与逐步撤销一致。返回是否发生了合并。
   */
  recordNodeCommand(input: NodeCommandInput): boolean {
    const at = input.at ?? Date.now();
    // 事务内不按 mergeKey 合并：反正外面会整段折叠，提前合并只会让顺序判断变复杂
    if (this.pending) {
      this.pending.push({
        kind: 'node',
        pageId: input.pageId,
        command: input.command,
        inverse: input.inverse,
        mergeKey: input.mergeKey,
        at
      });
      return false;
    }
    const last = this.past.at(-1);
    const canMerge =
      Boolean(input.mergeKey) &&
      last?.kind === 'node' &&
      last.mergeKey === input.mergeKey &&
      last.pageId === input.pageId &&
      at - (last.at ?? 0) <= (input.withinMs ?? 1200);

    if (canMerge && last?.kind === 'node') {
      last.command.patches = [...last.command.patches, ...input.command.patches];
      last.inverse.patches = [...input.inverse.patches, ...last.inverse.patches];
      last.at = at;
      return true;
    }

    this.record({
      kind: 'node',
      pageId: input.pageId,
      command: input.command,
      inverse: input.inverse,
      mergeKey: input.mergeKey,
      at
    });
    return false;
  }

  /** 取一步可撤销的操作：条目同时被挪进重做栈（调用方随后自行应用到工程上） */
  undo(): HistoryEntry | null {
    // 事务没配对收口就先收：宁可多一步，也不能把暂存条目弄丢
    if (this.txDepth > 0) this.endTransaction();
    const entry = this.past.pop();
    if (!entry) return null;
    this.future.push(entry);
    return entry;
  }

  /** 取一步可重做的操作：条目同时被挪回撤销栈 */
  redo(): HistoryEntry | null {
    if (this.txDepth > 0) this.endTransaction();
    const entry = this.future.pop();
    if (!entry) return null;
    this.past.push(entry);
    return entry;
  }
}

/**
 * 把一条历史条目应用回工程：`undo` 走逆补丁 / `before`，`redo` 走补丁 / `after`。
 *
 * 纯函数（除了 nav / pages / theme 的原地赋值，返回的仍是同一个工程对象），
 * 拿到工程外面就能测，不必把编辑器整个搭起来。
 */
export function applyHistoryEntry(project: Project, entry: HistoryEntry, direction: 'undo' | 'redo'): Project {
  const pick = <T>(pair: { before: T; after: T }): T =>
    structuredClone(direction === 'undo' ? pair.before : pair.after);

  switch (entry.kind) {
    case 'node':
      return direction === 'undo'
        ? undoCommand(project, entry.inverse, entry.pageId)
        : applyCommand(project, entry.command, entry.pageId).project;
    case 'compound': {
      // 撤销必须倒着走：后一步依赖前一步的中间态
      const ordered = direction === 'undo' ? [...entry.entries].reverse() : entry.entries;
      let next = project;
      for (const inner of ordered) next = applyHistoryEntry(next, inner, direction);
      return next;
    }
    case 'nav':
      project.nav = pick(entry);
      return project;
    case 'theme':
      project.theme = pick(entry);
      return project;
    case 'pages':
      project.pages = pick(entry);
      return project;
    case 'site': {
      const state = pick(entry);
      project.name = state.name;
      project.site = state.site;
      return project;
    }
  }
}