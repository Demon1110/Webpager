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
  /** 负值类（`-mt-4` / `-translate-x-1/2`） */
  negative?: boolean;
  /** 强制优先级（`!p-4` 或 `p-4!`） */
  important?: boolean;
}

const INTENT_SORTED: string[] = [...INTENT_GROUPS].sort((a, b) => b.length - a.length);
const COLOR_SET = new Set<string>(COLOR_GROUPS);

const VARIANTS = new Set([
  /* 断点 */
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'max-sm',
  'max-md',
  'max-lg',
  'max-xl',
  'max-2xl',
  /* 状态 */
  'hover',
  'focus',
  'focus-visible',
  'focus-within',
  'active',
  'visited',
  'disabled',
  'checked',
  'required',
  'invalid',
  'target',
  /* 组 / 兄弟 */
  'group-hover',
  'group-focus',
  'group-active',
  'peer-hover',
  'peer-focus',
  'peer-checked',
  /* 位置 */
  'first',
  'last',
  'only',
  'odd',
  'even',
  'first-of-type',
  'last-of-type',
  /* 环境 */
  'dark',
  'motion-safe',
  'motion-reduce',
  'print'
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

/** 双词 / 三词族：grid-cols-2、space-y-6、border-t-2 这类，按最长族名切开才能生成 */
const MULTIWORD_UTILITIES = [
  'grid-cols',
  'grid-rows',
  'grid-flow',
  'col-span',
  'col-start',
  'col-end',
  'row-span',
  'row-start',
  'row-end',
  'auto-cols',
  'auto-rows',
  'space-x',
  'space-y',
  'divide-x',
  'divide-y',
  'border-x',
  'border-y',
  'border-t',
  'border-r',
  'border-b',
  'border-l',
  'border-s',
  'border-e',
  'bg-gradient-to',
  'justify-items',
  'justify-self',
  'place-items',
  'place-content',
  'place-self',
  'transition',
  'translate-x',
  'translate-y',
  'line-clamp'
];

export function parseUtilityClass(raw: string): UtilityToken | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // `!p-4` / `p-4!` 两种 Tailwind 语法都认
  let working = trimmed;
  let important = false;
  if (working.startsWith('!')) {
    important = true;
    working = working.slice(1);
  }
  if (working.endsWith('!')) {
    important = true;
    working = working.slice(0, -1);
  }

  const { variants, rest: afterVariants } = splitLeadingVariants(working);
  if (!afterVariants) return null;

  // 负值：`-mt-4`
  let negative = false;
  let rest = afterVariants;
  if (rest.startsWith('-')) {
    negative = true;
    rest = rest.slice(1);
  }

  const flags = {
    ...(important ? { important: true } : {}),
    ...(negative ? { negative: true } : {})
  };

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
      isColorGroup: COLOR_SET.has(utility),
      ...flags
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
        isColorGroup: false,
        ...flags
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
        isColorGroup: false,
        ...flags
      };
    }
  }

  const multiword = MULTIWORD_UTILITIES.find((name) => rest === name || rest.startsWith(`${name}-`));
  if (multiword) {
    return {
      raw,
      variants,
      utility: multiword,
      value: rest === multiword ? '' : rest.slice(multiword.length + 1),
      arbitrary: false,
      isIntentGroup: false,
      isColorGroup: COLOR_SET.has(multiword),
      ...flags
    };
  }

  const dash = rest.indexOf('-');
  const utility = dash === -1 ? rest : rest.slice(0, dash);
  const value = dash === -1 ? '' : rest.slice(dash + 1);

  return {
    raw,
    variants,
    utility,
    value,
    arbitrary: false,
    isIntentGroup: false,
    isColorGroup: COLOR_SET.has(utility),
    ...flags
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
