/**
 * Tailwind 取值刻度表（纯数据，无逻辑）。
 *
 * 数值按 Tailwind v3 的默认取值表折算成 px，便于画布上直接读数；
 * 调这些表等于调工具类的手感，改之前先看 `runtime.ts` 的 `lengthOf` 怎么用。
 */

/** 间距刻度（Tailwind 默认 0.25rem 基准，这里换成 px 便于读数） */
export const SPACE: Record<string, string> = {
  '0': '0px',
  '0.5': '2px',
  '1': '4px',
  '1.5': '6px',
  '2': '8px',
  '2.5': '10px',
  '3': '12px',
  '3.5': '14px',
  '4': '16px',
  '5': '20px',
  '6': '24px',
  '7': '28px',
  '8': '32px',
  '9': '36px',
  '10': '40px',
  '11': '44px',
  '12': '48px',
  '13': '52px',
  '14': '56px',
  '15': '60px',
  '16': '64px',
  '17': '68px',
  '18': '72px',
  '19': '76px',
  '20': '80px',
  '21': '84px',
  '22': '88px',
  '23': '92px',
  '24': '96px',
  '25': '100px',
  '28': '112px',
  '30': '120px',
  '32': '128px',
  '35': '140px',
  '36': '144px',
  '40': '160px',
  '44': '176px',
  '45': '180px',
  '48': '192px',
  '50': '200px',
  '52': '208px',
  '55': '220px',
  '56': '224px',
  '60': '240px',
  '64': '256px',
  '65': '260px',
  '70': '280px',
  '72': '288px',
  '75': '300px',
  '80': '320px',
  '85': '340px',
  '90': '360px',
  '95': '380px',
  '96': '384px',
  px: '1px',
  auto: 'auto'
};

/** 宽高专用比例 */
export const FRACTION: Record<string, string> = {
  '1/2': '50%',
  '1/3': '33.333333%',
  '2/3': '66.666667%',
  '1/4': '25%',
  '2/4': '50%',
  '3/4': '75%',
  '1/5': '20%',
  '2/5': '40%',
  '3/5': '60%',
  '4/5': '80%',
  '1/6': '16.666667%',
  '2/6': '33.333333%',
  '3/6': '50%',
  '4/6': '66.666667%',
  '5/6': '83.333333%',
  '1/12': '8.333333%',
  '2/12': '16.666667%',
  '3/12': '25%',
  '4/12': '33.333333%',
  '5/12': '41.666667%',
  '6/12': '50%',
  '7/12': '58.333333%',
  '8/12': '66.666667%',
  '9/12': '75%',
  '10/12': '83.333333%',
  '11/12': '91.666667%',
  full: '100%'
};

export const RADIUS: Record<string, string> = {
  none: '0px',
  sm: '2px',
  DEFAULT: '4px',
  '': '4px',
  md: '6px',
  lg: '8px',
  xl: '12px',
  '2xl': '16px',
  '3xl': '24px',
  full: '9999px'
};

export const FONT_SIZE: Record<string, [string, string]> = {
  xs: ['12px', '16px'],
  sm: ['14px', '20px'],
  base: ['16px', '24px'],
  lg: ['18px', '28px'],
  xl: ['20px', '28px'],
  '2xl': ['24px', '32px'],
  '3xl': ['30px', '36px'],
  '4xl': ['36px', '40px'],
  '5xl': ['48px', '1'],
  '6xl': ['60px', '1'],
  '7xl': ['72px', '1'],
  '8xl': ['96px', '1'],
  '9xl': ['128px', '1']
};

export const FONT_WEIGHT: Record<string, string> = {
  thin: '100',
  extralight: '200',
  light: '300',
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900'
};

export const FONT_FAMILY: Record<string, string> = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'
};

export const LEADING: Record<string, string> = {
  none: '1',
  tight: '1.25',
  snug: '1.375',
  normal: '1.5',
  relaxed: '1.625',
  loose: '2',
  3: '12px',
  4: '16px',
  5: '20px',
  6: '24px',
  7: '28px',
  8: '32px',
  9: '36px',
  10: '40px'
};

export const TRACKING: Record<string, string> = {
  tighter: '-0.05em',
  tight: '-0.025em',
  normal: '0em',
  wide: '0.025em',
  wider: '0.05em',
  widest: '0.1em'
};

export const SHADOW: Record<string, string> = {
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  DEFAULT: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  '': '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)',
  inner: 'inset 0 2px 4px 0 rgb(0 0 0 / 0.05)',
  none: 'none'
};

export const SIDES: Record<string, string[]> = {
  p: ['padding'],
  px: ['padding-left', 'padding-right'],
  py: ['padding-top', 'padding-bottom'],
  ps: ['padding-inline-start'],
  pe: ['padding-inline-end'],
  pt: ['padding-top'],
  pr: ['padding-right'],
  pb: ['padding-bottom'],
  pl: ['padding-left'],
  m: ['margin'],
  mx: ['margin-left', 'margin-right'],
  my: ['margin-top', 'margin-bottom'],
  ms: ['margin-inline-start'],
  me: ['margin-inline-end'],
  mt: ['margin-top'],
  mr: ['margin-right'],
  mb: ['margin-bottom'],
  ml: ['margin-left'],
  inset: ['top', 'right', 'bottom', 'left'],
  'inset-x': ['left', 'right'],
  'inset-y': ['top', 'bottom'],
  top: ['top'],
  right: ['right'],
  bottom: ['bottom'],
  left: ['left'],
  'border-x': ['border-left-width', 'border-right-width'],
  'border-y': ['border-top-width', 'border-bottom-width'],
  'border-t': ['border-top-width'],
  'border-r': ['border-right-width'],
  'border-b': ['border-bottom-width'],
  'border-l': ['border-left-width'],
  'border-s': ['border-inline-start-width'],
  'border-e': ['border-inline-end-width'],
  gap: ['gap'],
  'gap-x': ['column-gap'],
  'gap-y': ['row-gap']
};
