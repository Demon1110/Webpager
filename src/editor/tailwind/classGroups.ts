/**
 * 可被"意图改写"的 Tailwind 类族（单一样式来源，§5.4）。
 * 只列间距 / gap / 对齐 / 圆角；颜色不进类族，颜色与背景一律落覆盖类。
 */
export const INTENT_GROUPS = [
  'px',
  'py',
  'pt',
  'pr',
  'pb',
  'pl',
  'mx',
  'my',
  'mt',
  'mr',
  'mb',
  'ml',
  'gap-x',
  'gap-y',
  'gap',
  'rounded-tl',
  'rounded-tr',
  'rounded-br',
  'rounded-bl',
  'rounded-t',
  'rounded-r',
  'rounded-b',
  'rounded-l',
  'rounded',
  'text-left',
  'text-center',
  'text-right',
  'p',
  'm'
] as const;

export type IntentGroup = (typeof INTENT_GROUPS)[number];

/** 颜色族只用于识别与告警，不参与改写 */
export const COLOR_GROUPS = ['bg', 'text', 'border', 'ring', 'divide', 'placeholder'] as const;

export const SPACING_TOKENS = ['none', 'xs', 'sm', 'md', 'lg', 'xl'] as const;
export type SpacingTokenName = (typeof SPACING_TOKENS)[number];

/** token → px（§5.4 映射表） */
export const SPACING_PX: Record<SpacingTokenName, number> = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 40
};

/** 单轴类族 → 对应 CSS 属性（用于把意图写回类名时选择族） */
export const SPACING_GROUP_BY_AXIS = {
  paddingY: ['py', 'pt', 'pb'],
  paddingX: ['px', 'pl', 'pr'],
  marginY: ['my', 'mt', 'mb']
} as const;
