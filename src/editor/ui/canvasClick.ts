/**
 * 画布点击 → 意图。纯函数，不碰 DOM（除 `Element.closest`），也不改任何状态。
 *
 * 这段判断以前是 `bindChrome` 里 25 行 `if` 套 `if`，难点不在长度而在**优先级**：
 * 就地改字要吃掉所有点击、明暗按钮不参与选中、锁定图层要拦、点页面根等于点空白。
 * 抽出来之后这些优先级成了可断言的列表，改一个分支不会顺手把另一个挤掉。
 */
import type { Node } from '../model/types';

export type CanvasClickIntent =
  /** 就地改字里的点击：留给浏览器挪光标，别重绘 */
  | { kind: 'ignore' }
  /** 画布上的明暗切换按钮：只切预览，不参与选中 */
  | { kind: 'toggle-scheme' }
  /** 锁定图层：提示去解锁，不改选中 */
  | { kind: 'locked' }
  /** 点到了页面根或画布空白：回到「页面设置」 */
  | { kind: 'clear' }
  /** 选中某个节点 */
  | { kind: 'select'; nodeId: string };

export interface CanvasClickPlan {
  /**
   * 是否拦掉默认行为。画布里的 `<a>` / `button` / `submit` / `label[for]`
   * 只用于选中——真让它们导航或提交，编辑状态就丢了。
   */
  preventDefault: boolean;
  intent: CanvasClickIntent;
}

export interface CanvasClickInput {
  target: EventTarget | null;
  /** 页面根 id：点它与点空白等价（根不是可编辑元素） */
  rootId: string;
  nodeOf: (nodeId: string) => Node | null;
}

/** 这些元素在画布里只用于选中 */
const INTERACTIVE = 'a, button, input[type="submit"], label[for]';

export function resolveCanvasClick({ target, rootId, nodeOf }: CanvasClickInput): CanvasClickPlan {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return { preventDefault: false, intent: { kind: 'ignore' } };

  // 优先级 1：正在就地改字——点进来是挪光标，任何决策都不能抢
  if (el.closest('[contenteditable="true"]')) return { preventDefault: false, intent: { kind: 'ignore' } };

  const interactive = Boolean(el.closest(INTERACTIVE));

  // 优先级 2：明暗切换按钮（它本身常是 button，所以顺带 preventDefault）
  if (el.closest('.wp-theme-toggle')) return { preventDefault: true, intent: { kind: 'toggle-scheme' } };

  const host = el.closest<HTMLElement>('[data-wp-id]');
  const nodeId = host?.dataset.wpId ?? null;
  const node = nodeId ? nodeOf(nodeId) : null;

  // 优先级 3：锁定图层不可选中（与 GrapesJS `locked` 一致），避免误拖误删
  if (node && node.kind === 'element' && node.locked) {
    return { preventDefault: interactive, intent: { kind: 'locked' } };
  }

  // 优先级 4：没点到节点 / 点到了页面根 / 节点已不存在（悬挂 id），都算「回到页面设置」。
  // 悬挂 id 以前会照选不误，把查不到的 id 写进状态树；按空白处理更稳。
  if (!nodeId || !node || nodeId === rootId) return { preventDefault: interactive, intent: { kind: 'clear' } };

  return { preventDefault: interactive, intent: { kind: 'select', nodeId } };
}
