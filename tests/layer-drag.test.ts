/** 图层树排序：上移 / 下移的边界、拖拽落点的三种区域与拒收条件 */
import { describe, expect, it } from 'vitest';
import { layerDropZone, nudgeLayer, resolveLayerDrop, type LayerOrderPort } from '../src/editor/ui/layerDrag';
import type { ElementNode, Node } from '../src/editor/model/types';

/** 根 > [section > [p, div], header]；路径 / 位置表手写好，端口只当查询器 */
function el(id: string, tag: string, children: Node[] = []): ElementNode {
  return { kind: 'element', id, tag, children, attrs: {}, classList: [], fragment: null };
}

function makePort(tree: ElementNode[], over: Partial<LayerOrderPort> = {}) {
  const root = el('root', 'body', tree);
  const paths = new Map<string, string[]>();
  const places = new Map<string, { parentId: string; index: number }>();
  const nodes = new Map<string, Node>();
  const walk = (node: ElementNode, path: string[]): void => {
    nodes.set(node.id, node);
    paths.set(node.id, path);
    (node.children ?? []).forEach((child, index) => {
      places.set(child.id, { parentId: node.id, index });
      if (child.kind === 'element') walk(child, [...path, child.id]);
    });
  };
  walk(root, ['root']);
  const moves: Array<{ id: string; index: number }> = [];
  const port: LayerOrderPort = {
    nodeOf: (id) => nodes.get(id) ?? null,
    pathOf: (id) => paths.get(id) ?? null,
    locationOf: (id) => places.get(id) ?? null,
    siblingCount: (id) => {
      const place = places.get(id);
      if (!place) return null;
      return (nodes.get(place.parentId) as ElementNode).children?.length ?? null;
    },
    isDroppable: (id) => nodes.get(id)?.kind === 'element' && ['root', 'root2', 'sec'].includes(id),
    move: (id, target) => moves.push({ id, index: target.index }),
    ...over
  };
  return { port, moves, root };
}

const tree = (): ElementNode[] => [
  el('sec', 'section', [el('p1', 'p'), el('p2', 'p')]),
  el('hd', 'header')
];

describe('nudgeLayer', () => {
  it('往下移一档写成「第 next+1 个之前」（元素先被摘走）', () => {
    const { port, moves } = makePort(tree());
    nudgeLayer(port, 'sec', 1);
    expect(moves).toEqual([{ id: 'sec', index: 2 }]);
  });

  it('往上移一档就是插到前一个之前', () => {
    const { port, moves } = makePort(tree());
    nudgeLayer(port, 'hd', -1);
    expect(moves).toEqual([{ id: 'hd', index: 0 }]);
  });

  it('已经在头尾则什么都不做（不产生空提交）', () => {
    const { port, moves } = makePort(tree());
    nudgeLayer(port, 'sec', -1);
    nudgeLayer(port, 'hd', 1);
    expect(moves).toEqual([]);
  });
});

describe('resolveLayerDrop', () => {
  it('插到目标前面 / 后面：跟随目标的父级，可以跨层', () => {
    const { port } = makePort(tree());
    expect(resolveLayerDrop(port, 'hd', 'p2', 'before')).toEqual({ parentPath: ['root', 'sec'], index: 1, slot: undefined });
    expect(resolveLayerDrop(port, 'hd', 'p2', 'after')).toEqual({ parentPath: ['root', 'sec'], index: 2, slot: undefined });
  });

  it('放进目标里面：容器的子节点末尾', () => {
    const { port } = makePort(tree());
    expect(resolveLayerDrop(port, 'hd', 'sec', 'inside')).toEqual({ parentPath: ['root', 'sec'], index: 2 });
  });

  it('放进目标里面要求目标能收子节点（p 不行）；插到 p 前后是把它塞进 p 的父级', () => {
    const { port } = makePort(tree());
    expect(resolveLayerDrop(port, 'hd', 'sec', 'inside')).not.toBeNull();
    expect(resolveLayerDrop(port, 'sec', 'p1', 'inside')).toBeNull();
    expect(resolveLayerDrop(port, 'hd', 'p1', 'before')).toEqual({ parentPath: ['root', 'sec'], index: 0, slot: undefined });
  });

  it('不能拖进自己的子树，也不能拖到自己身上', () => {
    const { port } = makePort(tree());
    expect(resolveLayerDrop(port, 'sec', 'p1', 'before')).toBeNull();
    expect(resolveLayerDrop(port, 'sec', 'sec', 'inside')).toBeNull();
  });
});

describe('layerDropZone', () => {
  it('行高 26px：上 30% 前面、下 30% 后面、中间放进去', () => {
    const rect = { top: 100, height: 30 };
    expect(layerDropZone(rect, 103)).toBe('before');
    expect(layerDropZone(rect, 115)).toBe('inside');
    expect(layerDropZone(rect, 128)).toBe('after');
  });
});