/**
 * 图层排序的**端口适配**：把 `LayerOrderPort` 建在编辑器的公开面上。
 *
 * 为什么单独一层：上移 / 下移 / 拖到任意节点这套算法只有一份（`ui/layerDrag.ts`），
 * 但调用方有两个——app 里快捷键与悬浮菜单的 `nudge`、图层插件的树。两边各自实现
 * 「同级下标怎么算、落点怎么写」必然漂移（同父下移 −1、到头不动、落回原位不提交），
 * 所以适配只写在这里，两边都拿这个 port。
 *
 * 只走公开面：`Nodes.get/parent/children/path` + `canContain` + `moveNodeTo`。
 * 对 app 仍然是 `import type`，不在运行时反向依赖编排层。
 */
import type { EditorApp } from '../app';
import type { Node } from '../model/types';
import type { LayerOrderPort } from './layerDrag';

export function createLayerOrderPort(editor: EditorApp): LayerOrderPort {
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
    // 与画布拖拽同一条写模型的路
    move: (id, target) => void editor.moveNodeTo(id, target)
  };
}

/** 节点在父级里的位置：先找 children，再逐个插槽找；根节点给 null */
export function locationOf(
  editor: EditorApp,
  id: string
): { parentId: string; slot?: string; index: number } | null {
  const parent: Node | null = editor.Nodes.parent(id);
  if (!parent || parent.kind !== 'element') return null;
  const index = editor.Nodes.children(parent.id).findIndex((child) => child.id === id);
  if (index >= 0) return { parentId: parent.id, index };
  for (const [slot, list] of Object.entries(parent.slots ?? {})) {
    const at = list.findIndex((child) => child.id === id);
    if (at >= 0) return { parentId: parent.id, slot, index: at };
  }
  return null;
}