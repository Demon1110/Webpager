/**
 * 图层排序的模型端口：把 `ui/layerDrag.ts` 那套纯算法接到**公开 API** 上。
 *
 * 这里不碰 `EditorApp` 的私有方法，全部走 `editor.Nodes` / `editor.moveNodeTo` /
 * `editor.canContain`——算法住在 ui 层（不知道模型），端口住在插件里（知道公开 API），
 * 两边都不需要互相认识。
 */
import type { EditorApp } from '../../app';
import type { LayerOrderPort } from '../../ui/layerDrag';
import type { Node } from '../../model/types';

export function createLayerPort(editor: EditorApp): LayerOrderPort {
  return {
    nodeOf: (id) => editor.Nodes.get(id),
    pathOf: (id) => editor.Nodes.path(id),
    locationOf: (id) => locationOf(editor, id),
    siblingCount: (id) => {
      const spot = locationOf(editor, id);
      return spot ? editor.Nodes.children(spot.parentId, spot.slot).length : null;
    },
    // 页面根永远能收；其余看组件类型声明的 droppable
    isDroppable: (id) => editor.canContain(id),
    // 落点写模型与画布拖拽同一条路（同父下移 −1、落回原位不提交都在那一层）
    move: (id, target) => void editor.moveNodeTo(id, target)
  };
}

/** 节点在父级里的位置：先找 children，再逐个插槽找 */
export function locationOf(
  editor: EditorApp,
  id: string
): { parentId: string; slot?: string; index: number } | null {
  const parent: Node | null = editor.Nodes.parent(id);
  if (!parent || parent.kind !== 'element') return null;
  const siblings = editor.Nodes.children(parent.id);
  const index = siblings.findIndex((child) => child.id === id);
  if (index >= 0) return { parentId: parent.id, index };
  for (const [slot, list] of Object.entries(parent.slots ?? {})) {
    const at = list.findIndex((child) => child.id === id);
    if (at >= 0) return { parentId: parent.id, slot, index: at };
  }
  return null;
}