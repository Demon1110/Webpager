/**
 * 画布上的拖动起点：在画布上按下并拖动，动的就是「这一整段」。
 *
 * 旧实现要求「Alt + 拖动」——既不好发现（没人会猜），在 Windows 上还会先被
 * 系统菜单抢走。现在直接按就能拖，规则只有一条：
 *
 * **动的是按下点所在的那一段（页面根的直接子块）**，不管按在它多深的位置。
 * 理由：段落文字、卡片、图注都在块里，按哪个位置其实都是「想挪这一块」；
 * 如果按最近的节点也算，按在一行字上就会只挪走那半句话。要拖更里面的东西，
 * 先选中它，再用悬浮工具条上的「拖动」把手——那里是明确的意图。
 *
 * 另外让出三类别处的指针语义：输入控件、`contenteditable` 区域、
 * 标了 `data-no-drag` 的装饰件。
 */
import type { Node } from '../model/types';

export interface CanvasDragSourceOptions {
  canvas: HTMLElement;
  nodeOf: (nodeId: string) => Node | null;
  /** 组件表里声明了 draggable 的类型才能被拿起 */
  canDrag: (node: Node | null) => boolean;
  /** 锁定图层：提示一句、不起拖 */
  onLocked: () => void;
  onSelect: (nodeId: string) => void;
  onStart: (event: PointerEvent, nodeId: string) => void;
}

const SKIP = 'input, textarea, select, [contenteditable="true"], [data-no-drag]';

export function bindCanvasDragSource(options: CanvasDragSourceOptions): () => void {
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const source = event.target as HTMLElement;
    if (source.closest(SKIP)) return;
    const page = options.canvas.querySelector('.wp-page');
    if (!page) return;

    // 爬到页面根的直接子块：拖动对象永远是「整段」，不是按下点那半句话
    let block = source.closest<HTMLElement>('[data-wp-id]');
    while (block && block.parentElement !== page) {
      block = block.parentElement?.closest<HTMLElement>('[data-wp-id]') ?? null;
    }
    const nodeId = block?.dataset.wpId;
    if (!nodeId) return;
    const node = options.nodeOf(nodeId);
    if (node?.kind === 'element' && node.locked) {
      options.onLocked();
      return;
    }
    if (!options.canDrag(node)) return;
    // 拦掉浏览器自己的文本选择与原生拖拽（图片、链接会抢先）
    event.preventDefault();
    options.onSelect(nodeId);
    options.onStart(event, nodeId);
  };
  const onDragStart = (event: Event): void => event.preventDefault();

  options.canvas.addEventListener('pointerdown', onPointerDown);
  options.canvas.addEventListener('dragstart', onDragStart);
  return () => {
    options.canvas.removeEventListener('pointerdown', onPointerDown);
    options.canvas.removeEventListener('dragstart', onDragStart);
  };
}