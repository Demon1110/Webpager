/**
 * 意图落地分工（§5.4）：
 * - Tailwind 节点：间距 / gap / 对齐 / 圆角 改写 utility 类
 * - 其余（颜色、背景、非 Tailwind 节点、片段节点）：落 `.wp-page .wp-n-<id>` 覆盖类
 */
import { overrideClassOf } from '../model/styleSheet';
import type { ElementNode, StyleIntent } from '../model/types';
import { SPACING_PX, type SpacingTokenName } from '../tailwind/classGroups';
import { parseUtilityClass, replaceGroupToken } from '../tailwind/parseUtilityClass';

/** token → Tailwind 间距刻度 */
export const TOKEN_TO_TW: Record<SpacingTokenName, string> = {
  none: '0',
  xs: '1',
  sm: '2',
  md: '4',
  lg: '6',
  xl: '10'
};

export const RADIUS_TO_TW: Record<SpacingTokenName, string> = {
  none: 'none',
  xs: 'sm',
  sm: 'md',
  md: 'lg',
  lg: 'xl',
  xl: '2xl'
};

export interface IntentResult {
  classList: string[];
  /** 需要写进覆盖类的声明（有序，便于字节稳定） */
  decls: string[];
}

function isTailwindNode(node: ElementNode): boolean {
  return node.fragment === null && node.classList.length > 0;
}

/**
 * @param restricted 受限模式（§6.3）：Tailwind 运行时不可用时，一律落覆盖类，不改 utility 类
 */
export function applyIntent(node: ElementNode, intent: StyleIntent, restricted = false): IntentResult {
  const tailwind = isTailwindNode(node) && !restricted;
  let classList = [...node.classList];
  const decls: string[] = [];

  const pushSpacing = (axis: 'paddingY' | 'paddingX' | 'marginY', token: SpacingTokenName) => {
    const prefix = axis === 'paddingY' ? 'py' : axis === 'paddingX' ? 'px' : 'my';
    const shorthand = axis === 'marginY' ? 'm' : 'p';
    if (tailwind) {
      // 先剔掉同属性的简写类（p-4 / m-4），否则 py-6 与 p-4 在同一 layer 里谁生效取决于源码顺序
      classList = classList.filter((raw) => {
        const parsed = parseUtilityClass(raw);
        return !(parsed && !parsed.arbitrary && parsed.utility === shorthand);
      });
      classList = replaceGroupToken(classList, prefix, TOKEN_TO_TW[token]);
    } else {
      const px = `${SPACING_PX[token]}px`;
      const props =
        axis === 'paddingY'
          ? ['padding-top', 'padding-bottom']
          : axis === 'paddingX'
            ? ['padding-left', 'padding-right']
            : ['margin-top', 'margin-bottom'];
      for (const prop of props) decls.push(`${prop}: ${px};`);
    }
  };

  if (intent.paddingY) pushSpacing('paddingY', intent.paddingY);
  if (intent.paddingX) pushSpacing('paddingX', intent.paddingX);
  if (intent.marginY) pushSpacing('marginY', intent.marginY);

  if (intent.gap) {
    if (tailwind) classList = replaceGroupToken(classList, 'gap', TOKEN_TO_TW[intent.gap]);
    else decls.push(`gap: ${SPACING_PX[intent.gap]}px;`);
  }

  if (intent.textAlign) {
    if (tailwind) classList = replaceGroupToken(classList, 'text-left', '').filter((c) => !c.startsWith('text-'));
    if (tailwind) classList.push(`text-${intent.textAlign}`);
    else decls.push(`text-align: ${intent.textAlign};`);
  }

  if (intent.radius) {
    if (tailwind) classList = replaceGroupToken(classList, 'rounded', RADIUS_TO_TW[intent.radius]);
    else decls.push(`border-radius: ${SPACING_PX[intent.radius]}px;`);
  }

  // 颜色与背景：一律覆盖类，永不改类族（§5.4）
  if (intent.textColor) decls.push(`color: ${intent.textColor};`);
  if (intent.background?.type === 'color') decls.push(`background-color: ${intent.background.value};`);

  return { classList, decls };
}

/** 旧路径的再导出：`overrideClassOf` 已归位到 `model/styleSheet`，这里只做兼容 */
export { overrideClassOf };
