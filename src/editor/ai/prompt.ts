/**
 * 提示词组装：把「模型该知道什么」压到可预期的字节数里。
 *
 * 三块拼装，顺序就是重要性：
 *   1. 契约（固定）：允许的标签、可用工具类、禁止项、输出格式；
 *   2. 项目摘要（可选）：主题令牌、断点、已有片段，让它复用而不是另造一套；
 *   3. 局部上下文（可选）：只有「改写选中区块」时才带子树 HTML。
 *
 * 类清单不手写：直接从 `tailwind/exact` 的键生成，再按「族 + 取值」压缩，
 * 避免清单和运行时能力漂移（清单说能用、运行时吐不出规则，是最难查的一类 bug）。
 */
import { DEFAULT_ALLOWED_TAGS } from '../sanitize/sanitizeHtml';
import { EXACT } from '../tailwind/exact';
import { FONT_SIZE, LEADING, RADIUS, SHADOW, SIDES, SPACE, TRACKING } from '../tailwind/scales';
import { GROUP_VARIANTS, RESPONSIVE, STATE_VARIANTS } from '../tailwind/variants';

export interface AiBriefFragment {
  id: string;
  name: string;
}

export interface AiProjectBrief {
  /** 设计令牌：名字 → 当前取值（只放核心十几个，别整张表塞进来） */
  themeTokens?: Record<string, string>;
  breakpoints?: { id: string; width: number }[];
  /** 已有片段，提示模型优先复用 */
  fragments?: AiBriefFragment[];
  /** 站点语言，影响文案 */
  locale?: string;
}

/** 目标预算（token）。超出就砍局部上下文，而不是砍契约 */
export const PROMPT_BUDGET_TOKENS = 4000;

/**
 * 粗估 token：中英混排按 3 字符 1 token 算。
 * 不引 tokenizer（几十 KB 的运行时，为一次估算不值），宁可估高。
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

let vocabularyCache: string | null = null;

/**
 * 常用间距 / 尺寸族。取值不逐个展开——`p-{0,1,…}` 这样每个族都列一遍要几千字符，
 * 反而挤掉项目摘要；这里给族名 + 刻度样本，并说明「其余刻度也支持」。
 */
const SPACING_FAMILIES = [...Object.keys(SIDES), 'w', 'h', 'min-w', 'min-h', 'max-w', 'max-h', 'size'];
const SPACING_SAMPLES = ['0', '1', '2', '3', '4', '6', '8', '12', '16', '24', '32', '48', '64'].filter(
  (value) => value in SPACE
);

/** `{a,b,c}` 形式，去掉空值与 DEFAULT，保证输出稳定 */
function setOf(values: string[]): string {
  return `{${[...new Set(values.filter((value) => value && value !== 'DEFAULT'))].join(',')}}`;
}

/**
 * 可用工具类的紧凑描述。
 *
 * 两块来源：`EXACT` 的整类（前缀 + 数字的键压成 `族-{值}`），
 * 以及运行时按刻度族解析的数值族（间距 / 字号 / 圆角…）。
 * 只从数据表生成、不手写清单——清单和运行时漂移是最难查的一类 bug。
 */
export function classVocabulary(): string {
  if (vocabularyCache) return vocabularyCache;
  const literal: string[] = [];
  const families = new Map<string, string[]>();

  for (const key of Object.keys(EXACT)) {
    const match = /^(.*)-(\d+(?:\.\d+)?)$/.exec(key);
    if (match) {
      const [, family, value] = match;
      const bucket = families.get(family) ?? [];
      bucket.push(value);
      families.set(family, bucket);
    } else {
      literal.push(key);
    }
  }
  const fromExact = [...families]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([family, values]) => `${family}-${setOf([...values].sort((left, right) => Number(left) - Number(right)))}`);

  const scaled = [
    `grid-cols-${setOf(['1', '2', '3', '4', '5', '6', '8', '12'])}`,
    `grid-rows-${setOf(['1', '2', '3', '4', '5', '6'])}`,
    `col-span-${setOf(['1', '2', '3', '4', '5', '6', 'full', ...Array.from({ length: 12 }, (_, index) => String(index + 1))])}`,
    `row-span-${setOf(['1', '2', '3', '4', '5', '6', 'full'])}`,
    `text-${setOf(Object.keys(FONT_SIZE))}`,
    `rounded-${setOf(Object.keys(RADIUS))}`,
    `leading-${setOf(Object.keys(LEADING))}`,
    `tracking-${setOf(Object.keys(TRACKING))}`,
    `shadow-${setOf(Object.keys(SHADOW))}`,
    `opacity-${setOf(['0', '5', '10', '20', '25', '30', '40', '50', '60', '70', '75', '80', '90', '95', '100'])}`,
    `z-${setOf(['0', '10', '20', '30', '40', '50'])}`
  ];

  vocabularyCache = [
    `整类：${literal.join(' ')}`,
    `数值族-${fromExact.join(' ')}`,
    `刻度族：${scaled.join(' ')}`,
    `间距/尺寸族可用刻度：${SPACING_SAMPLES.join(' ')}（p-4 即 padding:16px；其余刻度也支持），族名：${SPACING_FAMILIES.join(' ')}`
  ].join('\n');
  return vocabularyCache;
}

/** 变体前缀：只列本项目真的支持的那些，模型乱写 `md:` 之外的断点会被校验标出来 */
export function variantVocabulary(): string {
  return [...Object.keys(RESPONSIVE), ...Object.keys(STATE_VARIANTS), ...Object.keys(GROUP_VARIANTS)].join(' ');
}

const OUTPUT_CONTRACT = `输出要求：
- 只输出一段 HTML，不要解释、不要 Markdown 代码围栏、不要 \`\`\`html 包裹。
- 必须恰好一个根元素（用 <section> 或 <div> 包住全部内容）。
- 只用下面列出的标签和工具类；不要写 <script>、<style>、style=""、on* 事件属性、javascript: 链接。
- 图片用 <img> 并给 src 与 alt；没有素材时 src 用 https://picsum.photos/1600/900。
- 文案写具体内容，不要 Lorem ipsum，不要「标题一」这类占位。`;

function briefBlock(brief?: AiProjectBrief): string {
  if (!brief) return '';
  const lines: string[] = [];
  const tokens = Object.entries(brief.themeTokens ?? {});
  if (tokens.length) {
    lines.push(
      `主题令牌（优先用它们对应的工具类，别写死颜色）：${tokens
        .map(([name, value]) => `${name}=${value}`)
        .join('，')}`
    );
  }
  if (brief.breakpoints?.length) {
    lines.push(
      `断点：${brief.breakpoints.map((item) => `${item.id}≥${item.width}px`).join('，')}（只能用作工具类前缀）`
    );
  }
  if (brief.fragments?.length) {
    lines.push(`已有片段（可以整体复用其风格，但不要输出片段 id）：${brief.fragments.map((item) => item.name).join('、')}`);
  }
  if (brief.locale) lines.push(`文案语言：${brief.locale}`);
  return lines.length ? `\n项目现状：\n${lines.join('\n')}` : '';
}

/** 组装 system 提示词；`brief` 只影响「项目现状」一段 */
export function buildSystemPrompt(brief?: AiProjectBrief): string {
  return `你是网页版式生成器，为可视化页面编辑器产出可直接落地的 HTML 片段。
项目用 Tailwind 的一个子集渲染画布，**不认识的类会被静默丢弃**，所以类名必须来自下面的清单。

允许的标签：${[...DEFAULT_ALLOWED_TAGS].join(' ')}
允许的工具类（族-{取值} 表示该族可用这些取值；未列出的类不要用）：
${classVocabulary()}
允许的变体前缀：${variantVocabulary()}
暗色用 dark: 前缀（class 策略，不是系统偏好）；变体可以叠加，例如 md:grid-cols-3。
响应式默认移动优先：先写不带前缀的，再用 md:/lg: 覆盖。
${briefBlock(brief)}

${OUTPUT_CONTRACT}`;
}

/** 局部上下文超过预算时，保留骨架（首尾各一半），并明确告知被截断 */
export function truncateContext(html: string, maxChars: number): string {
  if (html.length <= maxChars) return html;
  const head = Math.floor(maxChars * 0.6);
  const tail = maxChars - head;
  return `${html.slice(0, head)}\n<!-- 中间 ${html.length - maxChars} 字符已省略 -->\n${html.slice(-tail)}`;
}

export interface UserMessageInput {
  prompt: string;
  /** 「改写选中的区块」时才带 */
  selectionHtml?: string;
  /** selectionHtml 的字符上限，默认 6000（约 2k token） */
  maxContextChars?: number;
}

/** 组装 user 消息：用户的描述在前，选中的上下文在后（模型先看意图，再看素材） */
export function buildUserMessage(input: UserMessageInput): string {
  const head = input.prompt.trim();
  if (!input.selectionHtml) return head;
  const context = truncateContext(input.selectionHtml, input.maxContextChars ?? 6000);
  return `${head}

下面是当前选中的区块 HTML，按上面的要求改写它（结构可以变，但视觉风格要与它一致）：
${context}`;
}