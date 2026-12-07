/** 产物 base.css：主题变量 + preflight + 粒子（§5.9，不另设 tokens.css） */
import { DEFAULT_THEME, type SiteTheme, themeToCss } from '../model/theme';
import { THEME_TOGGLE_CSS } from '../model/themeSwitch';
import { MOTION_CSS } from '../motion/motion';

/** 默认主题下的 base.css（不含用户主题时的基线，测试与兜底用） */
export const baseCss = buildBaseCss(DEFAULT_THEME);

/**
 * 生成 base.css。
 *
 * 顺序有讲究：preflight 在前、主题在后。
 * preflight 会把 h1–h6 的 font-size 归成 `inherit`，而主题的 `:where(.wp-page) h1` 与它同特异性
 * （`:where()` 贡献 0），只能靠“后写”取胜，所以主题必须写在 preflight 之后。
 * 反过来，主题对工具类永远让位：`:where()` 把特异性压到元素级，任何 `.text-3xl` / `.wp-n-*` 都能压过它。
 */
export function buildBaseCss(theme: SiteTheme = DEFAULT_THEME): string {
  return `*, ::before, ::after { box-sizing: border-box; border-width: 0; border-style: solid; }
html { -webkit-text-size-adjust: 100%; line-height: 1.5; }
body { margin: 0; font-family: var(--wp-font-body); color: var(--wp-color-text); background: var(--wp-color-bg); }
h1, h2, h3, h4, h5, h6 { font-size: inherit; font-weight: inherit; margin: 0; }
p, figure, blockquote, dl, dd { margin: 0; }
ul, ol { list-style: none; margin: 0; padding: 0; }
a { color: inherit; text-decoration: inherit; }
img, svg, video { display: block; max-width: 100%; height: auto; }
button { background: transparent; cursor: pointer; }
.wp-page { width: 100%; }
${THEME_TOGGLE_CSS}
${themeToCss(theme)}
${MOTION_CSS}`;
}
