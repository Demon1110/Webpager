/**
 * 类名 token 级解析（§5.4）。
 * 例：`md:hover:p-4` → variants=["md","hover"], utility="p", value="4"
 *     `rounded-t`     → utility="rounded-t", value=""（方位后缀不是值）
 *     `p-[13px]`      → utility="p", value="13px", arbitrary=true
 */
import { COLOR_GROUPS, INTENT_GROUPS } from './classGroups';

export interface UtilityToken {
  raw: string;
  variants: string[];
  /** 最长可识别族名；识别不出时等于去掉 variants 后的第一段 */
  utility: string;
  value: string;
  arbitrary: boolean;
  /** 是否是本工具会改写的意图族（间距 / gap / 对齐 / 圆角） */
  isIntentGroup: boolean;
  /** 是否颜色族（不改写，只做调色板告警） */
  isColorGroup: boolean;
}

const INTENT_SORTED: string[] = [...INTENT_GROUPS].sort((a, b) => b.length - a.length);
const COLOR_SET = new Set<string>(COLOR_GROUPS);

const VARIANTS = new Set([
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'hover',
  'focus',
  'active',
  'dark',
  'group-hover',
  'first',
  'last',
  'odd',
  'even'
]);

function splitLeadingVariants(token: string): { variants: string[]; rest: string } {
  const parts = token.split(':');
  const variants: string[] = [];
  while (parts.length > 1) {
    const head = parts[0];
    if (!VARIANTS.has(head)) break;
    variants.push(head);
    parts.shift();
  }
  return { variants, rest: parts.join(':') };
}

/** 双词族：grid-cols-2 / col-span-2 这类，按最长族名切开才能被运行时生成 */
const MULTIWORD_UTILITIES = ['grid-cols', 'col-span'];

export function parseUtilityClass(raw: string): UtilityToken | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const { variants, rest } = splitLeadingVariants(trimmed);
  if (!rest) return null;

  const arbitraryMatch = /^(?<utility>[a-z-]+)-\[(?<value>.+)\]$/.exec(rest);
  if (arbitraryMatch?.groups) {
    const { utility, value } = arbitraryMatch.groups;
    return {
      raw,
      variants,
      utility,
      value,
      arbitrary: true,
      isIntentGroup: INTENT_SORTED.includes(utility),
      isColorGroup: COLOR_SET.has(utility)
    };
  }

  // 最长族名匹配：rounded-tl 整体进 utility，value 为空
  for (const group of INTENT_SORTED) {
    if (rest === group) {
      return {
        raw,
        variants,
        utility: group,
        value: '',
        arbitrary: false,
        isIntentGroup: true,
        isColorGroup: false
      };
    }
    if (rest.startsWith(`${group}-`)) {
      return {
        raw,
        variants,
        utility: group,
        value: rest.slice(group.length + 1),
        arbitrary: false,
        isIntentGroup: true,
        isColorGroup: false
      };
    }
  }

  const dash = rest.indexOf('-');
  const utility = dash === -1 ? rest : rest.slice(0, dash);
  const value = dash === -1 ? '' : rest.slice(dash + 1);

  const multiword = MULTIWORD_UTILITIES.find((name) => rest.startsWith(`${name}-`));
  if (multiword) {
    return {
      raw,
      variants,
      utility: multiword,
      value: rest.slice(multiword.length + 1),
      arbitrary: false,
      isIntentGroup: false,
      isColorGroup: false
    };
  }

  return {
    raw,
    variants,
    utility,
    value,
    arbitrary: false,
    isIntentGroup: false,
    isColorGroup: COLOR_SET.has(utility)
  };
}

/** 同一个"utility + variants 组"的判定键：整组替换用 */
export function groupKey(token: UtilityToken): string {
  return `${[...token.variants].sort().join(':')}|${token.utility}`;
}

/**
 * 用新值替换某一族类名，返回新的 classList（不改写颜色族）。
 * 未命中同族时在末尾追加。
 */
export function replaceGroupToken(classList: string[], utility: string, nextValue: string): string[] {
  const out: string[] = [];
  let replaced = false;
  for (const raw of classList) {
    const token = parseUtilityClass(raw);
    if (token && !token.arbitrary && token.utility === utility) {
      if (!replaced) {
        out.push([...token.variants, nextValue === '' ? utility : `${utility}-${nextValue}`].join(':'));
        replaced = true;
      }
      continue;
    }
    out.push(raw);
  }
  if (!replaced) out.push(nextValue === '' ? utility : `${utility}-${nextValue}`);
  return out;
}
