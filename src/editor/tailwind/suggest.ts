/**
 * 类名补全候选（「类名 · Tailwind」输入框用）。
 *
 * 候选**不手写**：全部由运行时自己的数据表拼出来——`EXACT` 的整类、`scales` 的刻度、
 * `palette` 的色板、`variants` 的变体前缀。清单手写就会和运行时漂移（提示里有的类
 * 运行时吐不出规则），这正是之前踩过的坑，所以这里只做「同一份表换个拼法」。
 *
 * 匹配规则刻意简单：只看前缀，不做模糊、不做分词。排序 = 常用度 → 长度 → 字典序，
 * 取前 N 条；每条候选在出口处还要过一遍 `ruleForClass`，保证提示出来的都能真的生效。
 */
import { EXACT, SIZE_PROPS, SPACE_PROPS } from './exact';
import { PALETTE_FAMILIES, PALETTE_SHADES, SPECIAL_COLORS } from './palette';
import { FONT_SIZE, FONT_WEIGHT, FRACTION, LEADING, RADIUS, SHADOW, SPACE, TRACKING } from './scales';
import { GROUP_VARIANTS, RESPONSIVE, STATE_VARIANTS } from './variants';
import { ruleForClass } from './runtime';

export interface ClassSuggestion {
  /** 完整类名（带变体前缀），点选即写入 */
  value: string;
  /** 中文说明：这条类名干什么用的 */
  hint: string;
}

/** 候选来源的一条：值 + 说明 + 常用度（小的排前面） */
interface Candidate {
  value: string;
  hint: string;
  rank: number;
}

/** 高频类名。只影响排序，不影响是否出现——没在表里的照样按长度排在后面 */
const POPULAR = [
  'flex', 'inline-flex', 'grid', 'block', 'hidden', 'flex-col', 'flex-row', 'flex-wrap', 'flex-1',
  'items-center', 'items-start', 'items-end', 'justify-center', 'justify-between', 'justify-start',
  'gap-2', 'gap-4', 'gap-6', 'gap-8',
  'p-2', 'p-4', 'p-6', 'p-8', 'px-4', 'px-6', 'py-2', 'py-4', 'pt-4', 'pb-4',
  'mx-auto', 'mt-2', 'mt-4', 'mb-2', 'mb-4', 'mb-8', 'my-4',
  'w-full', 'h-full', 'w-1/2', 'min-h-screen', 'max-w-lg', 'max-w-3xl', 'max-w-6xl', 'size-4', 'size-6',
  'text-center', 'text-left', 'text-sm', 'text-base', 'text-lg', 'text-xl', 'text-2xl', 'text-3xl', 'text-4xl',
  'font-medium', 'font-semibold', 'font-bold', 'leading-relaxed', 'leading-tight', 'tracking-tight',
  'text-white', 'text-gray-500', 'text-gray-600', 'text-gray-900',
  'bg-white', 'bg-gray-50', 'bg-gray-100', 'bg-indigo-500', 'bg-transparent',
  'border', 'border-0', 'border-b', 'border-t', 'border-gray-200', 'border-transparent',
  'rounded', 'rounded-lg', 'rounded-xl', 'rounded-full', 'shadow', 'shadow-sm', 'shadow-md', 'shadow-lg',
  'overflow-hidden', 'relative', 'absolute', 'sticky', 'fixed',
  'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'col-span-2',
  'object-cover', 'object-center', 'transition', 'transition-colors', 'duration-200',
  'cursor-pointer', 'select-none', 'opacity-0', 'opacity-100', 'truncate', 'line-clamp-2',
  'space-y-2', 'space-y-4', 'space-x-2', 'container'
] as const;

/** 族 → 中文说明。取词时按「最长前缀」匹配，`rounded-tl` 会落到 `rounded` 上 */
const FAMILY_HINTS: Record<string, string> = {
  p: '内边距', px: '左右内边距', py: '上下内边距', ps: '起始侧内边距', pe: '结束侧内边距',
  pt: '上内边距', pr: '右内边距', pb: '下内边距', pl: '左内边距',
  m: '外边距', mx: '左右外边距', my: '上下外边距', ms: '起始侧外边距', me: '结束侧外边距',
  mt: '上外边距', mr: '右外边距', mb: '下外边距', ml: '左外边距',
  gap: '子项间距', 'gap-x': '列间距', 'gap-y': '行间距',
  inset: '四边定位偏移', 'inset-x': '左右定位偏移', 'inset-y': '上下定位偏移',
  top: '上偏移', right: '右偏移', bottom: '下偏移', left: '左偏移',
  w: '宽度', h: '高度', 'min-w': '最小宽度', 'min-h': '最小高度', 'max-w': '最大宽度', 'max-h': '最大高度',
  basis: '弹性基准宽度', size: '宽高同值',
  'space-x': '子元素横向间距', 'space-y': '子元素纵向间距',
  'translate-x': '水平位移', 'translate-y': '垂直位移', 'outline-offset': '轮廓外扩距离',
  'grid-cols': '栅格列数', 'grid-rows': '栅格行数', 'col-span': '跨列数', 'row-span': '跨行数',
  rounded: '圆角', text: '字号 / 文字色', bg: '背景色 / 渐变', font: '字体 / 字重',
  leading: '行高', tracking: '字距', shadow: '阴影', opacity: '不透明度', z: '层级',
  border: '边框宽度 / 颜色', ring: '描边环', divide: '分隔线', outline: '轮廓',
  transition: '过渡属性', duration: '过渡时长', delay: '过渡延迟', scale: '缩放', rotate: '旋转',
  'line-clamp': '行数截断', order: '排序', decoration: '下划线颜色', fill: 'SVG 填充',
  stroke: 'SVG 描边', accent: '表单强调色', caret: '光标色', placeholder: '占位符颜色',
  from: '渐变起点色', via: '渐变中间色', to: '渐变终点色', blur: '模糊', brightness: '亮度'
};

const VARIANT_HINTS: Record<string, string> = {
  sm: '≥640', md: '≥768', lg: '≥1024', xl: '≥1280', '2xl': '≥1536',
  'max-sm': '<640', 'max-md': '<768', 'max-lg': '<1024', 'max-xl': '<1280', 'max-2xl': '<1536',
  hover: '悬停', focus: '聚焦', 'focus-visible': '键盘聚焦', 'focus-within': '内部有焦点',
  active: '按下', visited: '已访问', disabled: '禁用', checked: '已勾选',
  required: '必填', invalid: '校验失败', target: '锚点目标',
  first: '第一个子元素', last: '最后一个子元素', only: '唯一子元素', odd: '奇数位', even: '偶数位',
  'first-of-type': '同类型第一个', 'last-of-type': '同类型最后一个',
  'group-hover': '父组悬停', 'group-focus': '父组聚焦', 'group-active': '父组按下',
  'peer-hover': '同级悬停', 'peer-focus': '同级聚焦', 'peer-checked': '同级勾选',
  dark: '深色', print: '打印', 'motion-safe': '允许动效', 'motion-reduce': '减少动效'
};

const COLOR_UTILITIES: [string, string][] = [
  ['bg', '背景色'], ['text', '文字色'], ['border', '边框色'], ['ring', '描边环颜色'],
  ['divide', '分隔线颜色'], ['from', '渐变起点色'], ['via', '渐变中间色'], ['to', '渐变终点色'],
  ['decoration', '下划线颜色'], ['outline', '轮廓颜色'], ['fill', 'SVG 填充'], ['stroke', 'SVG 描边'],
  ['accent', '表单强调色'], ['caret', '光标色'], ['placeholder', '占位符颜色']
];

/** 族名 → 说明：先精确命中，再按「最长前缀」退一步 */
function hintOf(family: string): string {
  if (FAMILY_HINTS[family]) return FAMILY_HINTS[family];
  let best = '';
  for (const key of Object.keys(FAMILY_HINTS)) {
    if (family.startsWith(`${key}-`) && key.length > best.length) best = key;
  }
  return best ? FAMILY_HINTS[best] : '';
}

/** `族-值` 展开成候选，同一族的说明相同 */
function pushFamily(out: Candidate[], family: string, values: readonly string[], hint = hintOf(family)): void {
  for (const value of values) out.push({ value: `${family}-${value}`, hint, rank: 1000 + value.length });
}

let cache: Candidate[] | null = null;

/** 全量候选（只建一次）。表大小 ~8k，前缀过滤是线性的，够用不必上索引 */
function candidates(): Candidate[] {
  if (cache) return cache;
  const out: Candidate[] = [];

  // 1. 整类：取值固定或语义化的那些（display / 定位 / flex 对齐 …）
  for (const key of Object.keys(EXACT)) {
    out.push({ value: key, hint: hintOf(key.split('-')[0]) || '固定取值', rank: 1000 + key.length });
  }

  // 2. 间距 / 尺寸：族 × 刻度。FRACTION 只给尺寸族，`p-1/2` 这种没有对应声明
  const spaceValues = Object.keys(SPACE);
  for (const family of SPACE_PROPS) pushFamily(out, family, spaceValues);
  for (const family of ['gap', 'gap-x', 'gap-y', 'inset', 'inset-x', 'inset-y', 'top', 'right', 'bottom', 'left']) {
    pushFamily(out, family, spaceValues);
  }
  for (const family of ['space-x', 'space-y', 'translate-x', 'translate-y', 'outline-offset']) {
    pushFamily(out, family, spaceValues);
  }
  const sizeValues = [...spaceValues, ...Object.keys(FRACTION), 'auto', 'full', 'screen', 'min', 'max', 'fit'];
  for (const family of Object.keys(SIZE_PROPS)) pushFamily(out, family, sizeValues);

  // 3. 颜色：色板族 × 档位 + 特殊色
  const colors = [
    ...PALETTE_FAMILIES.flatMap((family) => PALETTE_SHADES.map((shade) => `${family}-${shade}`)),
    ...SPECIAL_COLORS
  ];
  for (const [utility, hint] of COLOR_UTILITIES) pushFamily(out, utility, colors, hint);

  // 4. 刻度族：字号 / 圆角 / 行高 / 字距 / 阴影
  pushFamily(out, 'text', Object.keys(FONT_SIZE));
  pushFamily(out, 'font', Object.keys(FONT_WEIGHT));
  const radii = Object.keys(RADIUS).filter((key) => key !== 'DEFAULT');
  for (const side of ['t', 'b', 'l', 'r', 's', 'e', 'tl', 'tr', 'br', 'bl']) pushFamily(out, `rounded-${side}`, radii);
  pushFamily(out, 'rounded', radii);
  pushFamily(out, 'leading', [...Object.keys(LEADING), ...Object.keys(SPACE)]);
  pushFamily(out, 'tracking', Object.keys(TRACKING));
  pushFamily(out, 'shadow', Object.keys(SHADOW).filter((key) => key !== 'DEFAULT'));

  // 5. 栅格 / 层级 / 透明度 / 截断：运行时认数字，这里给常用档
  const steps = Array.from({ length: 12 }, (_, index) => String(index + 1));
  pushFamily(out, 'grid-cols', steps);
  pushFamily(out, 'grid-rows', steps.slice(0, 6));
  pushFamily(out, 'col-span', [...steps, 'full']);
  pushFamily(out, 'row-span', [...steps.slice(0, 6), 'full']);
  pushFamily(out, 'col-start', [...steps, 'auto']);
  pushFamily(out, 'col-end', [...steps, 'auto']);
  pushFamily(out, 'row-start', [...steps, 'auto']);
  pushFamily(out, 'row-end', [...steps, 'auto']);
  pushFamily(out, 'opacity', ['0', '5', '10', '20', '25', '30', '40', '50', '60', '70', '75', '80', '90', '95', '100']);
  pushFamily(out, 'z', ['0', '10', '20', '30', '40', '50']);
  pushFamily(out, 'order', ['first', 'last', 'none', ...steps.slice(0, 6)]);
  pushFamily(out, 'line-clamp', ['1', '2', '3', '4', '5', '6']);
  pushFamily(out, 'duration', ['75', '100', '150', '200', '300', '500', '700', '1000']);
  pushFamily(out, 'delay', ['75', '100', '150', '200', '300', '500', '700', '1000']);
  pushFamily(out, 'scale', ['0', '50', '75', '90', '95', '100', '105', '110', '125', '150']);
  pushFamily(out, 'rotate', ['0', '1', '2', '3', '6', '12', '45', '90', '180']);
  pushFamily(out, 'border', ['0', '2', '4', '8']);
  for (const side of ['border-x', 'border-y', 'border-t', 'border-r', 'border-b', 'border-l']) {
    pushFamily(out, side, ['0', '2', '4', '8']);
  }
  pushFamily(out, 'divide-x', ['0', '2', '4', '8']);
  pushFamily(out, 'divide-y', ['0', '2', '4', '8']);
  pushFamily(out, 'ring', ['0', '1', '2', '4', '8']);

  // 6. 去掉重复（EXACT 与展开表会有交集），并按说明长度稳定一下
  const seen = new Set<string>();
  const ranked: Candidate[] = [];
  for (const candidate of out) {
    if (seen.has(candidate.value)) continue;
    seen.add(candidate.value);
    ranked.push(candidate);
  }
  const popular = new Map<string, number>(POPULAR.map((value, index) => [value, index]));
  cache = ranked.sort((left, right) => {
    const rankDiff = (popular.get(left.value) ?? left.rank) - (popular.get(right.value) ?? right.rank);
    if (rankDiff !== 0) return rankDiff;
    if (left.value.length !== right.value.length) return left.value.length - right.value.length;
    return left.value.localeCompare(right.value);
  });
  return cache;
}

/**
 * 按前缀给建议。
 *
 * @param input 输入框里「当前 token」（调用方已经按空格/逗号切好）
 * @param limit 最多几条，默认 10
 * @param exclude 节点上已有的类名，不再重复提示
 */
export function suggestClasses(input: string, limit = 10, exclude: readonly string[] = []): ClassSuggestion[] {
  // 任意值写法里可能有冒号/方括号（`bg-[url(...)]`），按变体拆会拆错，直接不提示
  if (!input || input.includes('[')) return [];
  const parts = input.split(':');
  const fragment = parts.pop() ?? '';
  const variantPrefix = parts.map((part) => `${part}:`).join('');
  const taken = new Set(exclude);
  const utilities: ClassSuggestion[] = [];
  const variants: ClassSuggestion[] = [];
  // 出口统一校验：提示出来的一定能生成规则（`ruleForClass` 是运行时同一个函数）
  const valid = (value: string) => !taken.has(value) && ruleForClass(value, 'export') !== null;

  if (!fragment) {
    // 只写了变体（`md:`）：给这个变体下的常用类名，省得再从零敲
    for (const value of POPULAR) {
      if (utilities.length >= limit) break;
      if (valid(`${variantPrefix}${value}`)) utilities.push({ value: `${variantPrefix}${value}`, hint: hintOf(value.split('-')[0]) });
    }
    return utilities;
  }

  // 1. 工具类本体：前缀匹配，candidates() 已按常用度排好
  for (const candidate of candidates()) {
    if (utilities.length >= limit) break;
    if (!candidate.value.startsWith(fragment)) continue;
    const value = `${variantPrefix}${candidate.value}`;
    if (valid(value)) utilities.push({ value, hint: candidate.hint });
  }

  // 2. 变体前缀本身（`m` → `md:`）。只在没写变体时提示，否则会出现 `md:md:`
  if (!variantPrefix) {
    for (const name of [...Object.keys(RESPONSIVE), ...Object.keys(STATE_VARIANTS), ...Object.keys(GROUP_VARIANTS), 'dark']) {
      if (variants.length >= 3) break;
      if (!name.startsWith(fragment)) continue;
      if (ruleForClass(`${name}:${POPULAR[0]}`, 'export') !== null) {
        variants.push({ value: `${name}:`, hint: `变体 · ${VARIANT_HINTS[name] ?? name}` });
      }
    }
  }

  // 工具类优先占位，变体补在末尾：敲 `m` 时先看到 `m-4`，而不是一串 `max-md:`
  return [...utilities.slice(0, Math.max(0, limit - variants.length)), ...variants].slice(0, limit);
}