/**
 * 检查器「文字」段：元素只有一个文本子节点时直接编辑。
 *
 * 文本节点不占画布 DOM（点不到），所以只能从这里改。键入只预览，`change` 才入撤销栈。
 */
import type { ElementNode } from '../../model/types';
import { escapeHtml } from '../../util/escape';
import type { Translate } from '../inspector';

export interface TextHost {
  t: Translate;
  node: ElementNode;
  /** 输入中的实时预览：改内存 + 只重绘画布，不记撤销 */
  previewText(nodeId: string, textId: string, value: string): void;
  /** 失焦 / 回车：入撤销栈 */
  commitText(nodeId: string, textId: string, value: string): void;
}

/**
 * 内联原子：只占位置、不带文字的子节点。
 * 它们夹在文字里不影响「这段文字能就地改」——文本模型里文字本来就只是一个字符串，
 * 图标只是挂在旁边的装饰（`<p>标题<svg/>` / `<p><svg/>标题` 都算纯文字段落）。
 * 换行 `<br>` 不在此列：文本模型没有换行，硬改会把结构吃掉。
 */
const INLINE_ATOMS = new Set(['svg', 'img']);

/**
 * 取唯一文本子节点；不是「恰好一个文本子节点（其余只允许内联原子）」就返回 null。
 *
 * 放宽到允许 `svg` / `img` 的原因：往标题里插一个图标之后，这个节点仍然只有一段文字，
 * 只是多了个装饰；如果按「子节点必须只有一个」判死，双击就再也不能改字了。
 */
export function soleTextChild(node: ElementNode): { id: string; text: string } | null {
  const children = node.children ?? [];
  const texts = children.filter((child) => child.kind === 'text');
  if (texts.length !== 1) return null;
  const onlyAtoms = children.every(
    (child) => child === texts[0] || (child.kind === 'element' && INLINE_ATOMS.has(child.tag))
  );
  if (!onlyAtoms) return null;
  return { id: texts[0].id, text: texts[0].text };
}

export function textHtml(host: TextHost): string {
  const child = soleTextChild(host.node);
  if (!child) return '';
  return `<details class="wp-section" open><summary>${host.t('section.text')}</summary><div class="wp-section-body">
    <textarea class="wp-textarea" rows="3" data-text-node="${child.id}">${escapeHtml(child.text)}</textarea>
    <span class="wp-empty-hint">${host.t('也可以直接双击画布上的这段文字改：Enter 提交，Esc 放弃。')}</span>
  </div></details>`;
}

export function bindText(root: ParentNode, host: TextHost): void {
  const area = root.querySelector<HTMLTextAreaElement>('[data-text-node]');
  if (!area) return;
  const textId = area.dataset.textNode!;
  area.addEventListener('input', () => host.previewText(host.node.id, textId, area.value));
  area.addEventListener('change', () => host.commitText(host.node.id, textId, area.value));
}