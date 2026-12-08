/**
 * 属性面板的写回口径（数据侧）。
 *
 * 分工：视图 `attrs.ts` 只决定"什么时候调哪个回调"，"写进去的是什么"留在这里——
 * 布尔属性用空串（HTML 语义）、URL 属性允许清成空串、节点字段空串 / false 视为删除。
 * 这些差异最容易在搬代码时被悄悄改掉，所以单独成文件并配单测。
 */
import type { ElementNode } from '../../model/types';
import { BOOLEAN_ATTRS, isValidAttrName, urlAttrsOf } from '../../style/attrsSchema';
import type { AttrsHost } from './attrs';

export interface AttrWritePort {
  /** 走 `updateNode`：可撤销、可合并；`keepInspector` 表示不重绘检查器 */
  update(nodeId: string, mutate: (clone: ElementNode) => void, keepInspector: boolean): void;
  toast(message: string): void;
  rerender(): void;
}

/** 组装 `AttrsHost`：视图拿它渲染与绑定，宿主只提供三个端口 */
export function createAttrsHost(port: AttrWritePort, node: ElementNode, t: AttrsHost['t']): AttrsHost {
  return {
    t,
    node,
    open: true,
    setAttr: (key, value, keepInspector) => {
      port.update(
        node.id,
        (clone) => {
          const next = { ...clone.attrs };
          if (value === null) delete next[key];
          else if (typeof value === 'boolean') {
            if (value) next[key] = BOOLEAN_ATTRS.has(key) ? '' : 'true';
            else delete next[key];
          } else if (value.trim() === '' && !urlAttrsOf(clone.tag).has(key)) delete next[key];
          else next[key] = value;
          clone.attrs = next;
        },
        keepInspector
      );
    },
    setField: (key, value) => {
      port.update(
        node.id,
        (clone) => {
          const target = clone as unknown as Record<string, unknown>;
          if (value === '' || value === false || value === null) delete target[key];
          else target[key] = value;
        },
        true
      );
    },
    addAttr: (key, value) => {
      if (!isValidAttrName(key)) {
        port.toast('属性名不合法（小写字母开头，不能是事件或 style/class）');
        return;
      }
      if (/^(javascript|vbscript):/i.test(value)) {
        port.toast('该值不允许');
        return;
      }
      port.update(
        node.id,
        (clone) => {
          clone.attrs = { ...clone.attrs, [key]: value };
        },
        true
      );
      port.rerender();
    }
  };
}