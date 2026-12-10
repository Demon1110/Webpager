/**
 * Trait API（对应 GrapesJS `TraitManager`）。
 *
 * 两件事：
 * - 字段注册表：按标签（或 `*`）增删字段，检查器“标签属性”面板下次渲染就用新 schema；
 * - 节点属性读写：按字段写入 `attrs`（布尔字段按是否需要空串处理），统一进撤销栈。
 */
import type { AttrField } from '../style/attrsSchema';
import { attrFieldsFor, registerTraits, removeTrait } from '../style/attrsSchema';
import type { TraitsApi } from './contracts';

export interface TraitHost {
  getAttr(nodeId: string, key: string): string | null;
  setAttr(nodeId: string, key: string, value: string | boolean): boolean;
  removeAttr(nodeId: string, key: string): boolean;
}

export class TraitManager implements TraitsApi {
  constructor(private readonly host: TraitHost) {}

  /** 某标签的完整字段列表（含通用字段） */
  fields(tag: string): AttrField[] {
    return attrFieldsFor(tag);
  }

  /** 追加字段；`tag` 传 `*` 表示所有标签可见 */
  register(tag: string, fields: AttrField[], options: { override?: boolean } = {}): void {
    registerTraits(tag, fields, options);
  }

  unregister(tag: string, key: string): boolean {
    return removeTrait(tag, key);
  }

  get(nodeId: string, key: string): string | null {
    return this.host.getAttr(nodeId, key);
  }

  set(nodeId: string, key: string, value: string | boolean): boolean {
    return this.host.setAttr(nodeId, key, value);
  }

  remove(nodeId: string, key: string): boolean {
    return this.host.removeAttr(nodeId, key);
  }
}
