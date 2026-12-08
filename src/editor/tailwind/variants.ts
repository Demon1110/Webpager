/**
 * 变体（variants）表：响应式、状态、子元素、group、dark。
 *
 * 这些表只描述"前缀拼成什么选择器"，怎么套在规则外层由 `runtime.ts` 的
 * `ruleForClass` 决定——`canvas` 模式把媒体查询换成画布断档属性选择器。
 */

export const RESPONSIVE: Record<string, string> = {
  sm: '(min-width: 640px)',
  md: '(min-width: 768px)',
  lg: '(min-width: 1024px)',
  xl: '(min-width: 1280px)',
  '2xl': '(min-width: 1536px)',
  'max-sm': '(max-width: 639px)',
  'max-md': '(max-width: 767px)',
  'max-lg': '(max-width: 1023px)',
  'max-xl': '(max-width: 1279px)',
  'max-2xl': '(max-width: 1535px)',
  'motion-safe': '(prefers-reduced-motion: no-preference)',
  'motion-reduce': '(prefers-reduced-motion: reduce)',
  print: 'print'
};

export const STATE_VARIANTS: Record<string, string> = {
  hover: ':hover',
  focus: ':focus',
  'focus-visible': ':focus-visible',
  'focus-within': ':focus-within',
  active: ':active',
  visited: ':visited',
  disabled: ':disabled',
  checked: ':checked',
  required: ':required',
  invalid: ':invalid',
  target: ':target'
};

export const PSEUDO_CHILD: Record<string, string> = {
  first: ':first-child',
  last: ':last-child',
  only: ':only-child',
  odd: ':nth-child(odd)',
  even: ':nth-child(even)',
  'first-of-type': ':first-of-type',
  'last-of-type': ':last-of-type'
};

export const GROUP_VARIANTS: Record<string, string> = {
  'group-hover': '.group:hover',
  'group-focus': '.group:focus',
  'group-active': '.group:active',
  'peer-hover': '.peer:hover',
  'peer-focus': '.peer:focus',
  'peer-checked': '.peer:checked'
};

/**
 * `dark:` 走 Tailwind 的 class 策略（`darkMode: 'class'`），不是 `prefers-color-scheme`。
 * 这样站点的明暗切换按钮只改根元素上的 `.dark`，工具类与主题变量一起翻，
 * 不必为“跟随系统 / 手动切换”维护两套 CSS。
 */
export const DARK_VARIANT = ':is(.dark *)';
