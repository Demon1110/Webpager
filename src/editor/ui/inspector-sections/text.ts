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

/** 取唯一文本子节点；不是「恰好一个文本子节点」就返回 null（此时不出这一段） */
export function soleTextChild(node: ElementNode): { id: string; text: string } | null {
  const children = node.children ?? [];
  if (children.length !== 1 || children[0].kind !== 'text') return null;
  return { id: children[0].id, text: children[0].text };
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