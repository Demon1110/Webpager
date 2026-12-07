/** 产物 base.css：常量 + preflight（§5.9，不另设 tokens.css） */
import { MOTION_CSS } from '../motion/motion';

export const baseCss = `:root {
  --wp-space-xs: 4px;
  --wp-space-sm: 8px;
  --wp-space-md: 16px;
  --wp-space-lg: 24px;
  --wp-space-xl: 40px;
  --wp-color-text: #111827;
  --wp-color-bg: #ffffff;
}
*, ::before, ::after { box-sizing: border-box; border-width: 0; border-style: solid; }
html { -webkit-text-size-adjust: 100%; line-height: 1.5; }
body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--wp-color-text); background: var(--wp-color-bg); }
h1, h2, h3, h4, h5, h6 { font-size: inherit; font-weight: inherit; margin: 0; }
p, figure, blockquote, dl, dd { margin: 0; }
ul, ol { list-style: none; margin: 0; padding: 0; }
a { color: inherit; text-decoration: inherit; }
img, svg, video { display: block; max-width: 100%; height: auto; }
button { background: transparent; cursor: pointer; }
.wp-page { width: 100%; }
${MOTION_CSS}`;
