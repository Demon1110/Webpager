/** Tailwind v3.4 默认调色板（22 族 × 11 档 + 特殊色），随工程新建（§6.1 W-TW-UNDEFINED 判定源） */

export const PALETTE_FAMILIES = [
  'slate',
  'gray',
  'zinc',
  'neutral',
  'stone',
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose'
] as const;

export const PALETTE_SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;

export const SPECIAL_COLORS = ['transparent', 'current', 'black', 'white'] as const;

const shades = new Set<number>(PALETTE_SHADES);
const families = new Set<string>(PALETTE_FAMILIES);
const specials = new Set<string>(SPECIAL_COLORS);

/**
 * 判断一个颜色 token（如 `red-500`、`black`）是否在默认调色板内。
 * 支持带不透明度后缀的写法：`red-500/50`。
 */
export function isPaletteColor(token: string): boolean {
  const [name] = token.split('/');
  if (specials.has(name)) return true;
  const match = /^(?<family>[a-z]+)-(?<shade>\d{2,3})$/.exec(name);
  if (!match?.groups) return false;
  const { family, shade } = match.groups;
  return families.has(family) && shades.has(Number(shade));
}
