/**
 * 顺序键（fractional index / LSEQ 的简化版）。
 *
 * 协作里「把节点放在第 3 位」不能用下标表达 —— 下标是位置，两端一旦同时插入就错位。
 * 这里给每个节点一个**字符串键**，兄弟按 `(ord, id)` 字典序排；插入只是在前后两个键之间
 * 再取一个键，与「谁先到」无关，所以合并结果天然一致。
 *
 * 字母表 62 位（0-9A-Za-z），`V` 是中位。键只会变长、不会重排，所以不需要 rebalance。
 */

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const MID = 31; // 'V'

const digit = (ch: string): number => DIGITS.indexOf(ch);

/** 在 `a` 之后取一个键（不设上界）。优先末位进一，避免键无限变长 */
function after(a: string): string {
  if (a === '') return DIGITS[MID];
  let i = a.length - 1;
  while (i >= 0 && a[i] === 'z') i -= 1;
  if (i < 0) return `${a}${DIGITS[MID]}`; // 全是 z：只能加长
  return `${a.slice(0, i)}${DIGITS[digit(a[i]) + 1]}`;
}

/**
 * 取一个满足 `lo < 结果 < hi` 的键。`lo = null` 表示「最前」，`hi = null` 表示「最后」。
 *
 * 纯函数、无随机：同样的 `(lo, hi)` 永远得到同一个键，所以两端对「同一个缝隙」的插入
 * 会得到相同的 ord，最终靠 `(ord, id)` 里的 id 决胜负 —— 这正是收敛需要的性质。
 */
export function ordBetween(lo: string | null, hi: string | null): string {
  const a = lo ?? '';
  const b = hi ?? null;
  if (b !== null && b !== '' && a >= b) {
    throw new Error(`ordBetween: 区间非法（${JSON.stringify(a)} >= ${JSON.stringify(b)}）`);
  }
  if (b === null || b === '') return after(a);

  if (a === '') {
    const head = digit(b[0]);
    if (head > 1) return DIGITS[Math.floor(head / 2)];
    // b 以 '0' / '1' 开头：借一位继续下钻（长度必然递减，能终止）
    return `0${ordBetween('', b.slice(1) || null)}`;
  }

  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;

  if (i === a.length) {
    // a 是 b 的前缀：在 a 后面补一位就够（'0' 也合法，任意扩展都 > a）
    return `${a}${DIGITS[Math.floor(digit(b[i]) / 2)]}`;
  }

  const low = digit(a[i]);
  const high = digit(b[i]);
  if (high - low > 1) return `${a.slice(0, i)}${DIGITS[Math.floor((low + high) / 2)]}`;
  // 相邻数字：借着 a 的剩余部分往后加长（a.slice(i+1) 比 a 短，能终止）
  return `${a.slice(0, i)}${DIGITS[low]}${after(a.slice(i + 1))}`;
}

/** 兄弟排序：先比 ord，ord 相同再比 id（id 是稳定标识，两端一致） */
export function compareSiblings(
  left: { ord: string; id: string },
  right: { ord: string; id: string }
): number {
  if (left.ord !== right.ord) return left.ord < right.ord ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/** 按当前顺序，在 `index` 处插入时该取的键（相对给定的兄弟键列表） */
export function ordAt(ordered: string[], index: number): string {
  const clamped = Math.max(0, Math.min(index, ordered.length));
  const lo = clamped > 0 ? ordered[clamped - 1] : null;
  const hi = clamped < ordered.length ? ordered[clamped] : null;
  return ordBetween(lo, hi);
}