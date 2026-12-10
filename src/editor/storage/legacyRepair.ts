/**
 * 旧存档的加载期修复：把历史工程里已经不合当前模型假设的数据就地改成规范形状。
 *
 * 这两件事以前长在 `app.ts` 里，但它们既不碰 DOM 也不碰 UI 状态——输入工程、输出
 * 修复条数，是纯粹的「读进来的数据 → 改成能用」的转换。放在存储层旁边，
 * 与 `migrations.ts`（版本迁移）分工明确：
 *
 * - `migrations.ts`：**版本**升级，按 `schemaVersion` 链式跑；
 * - 本文件：**同版本内的形状修复**，幂等，每次加载都跑一次。
 */
import { expandFragment } from '../fragments/expand';
import { getFragment } from '../fragments/registry';
import type { ComponentTypeRegistry } from '../model/components';
import type { DeviceBreakpoint } from '../model/devices';
import type { ElementNode, Node, PageNode, Project } from '../model/types';
import { renderNode, type RenderContext } from '../render/renderNode';

/**
 * 导航占位修复：早期展开实现会丢掉 `data-wp-nav` 属性，导致导航列表空掉。
 * 空 `<nav>` 一定是模板占位（导航项来自工程 nav，不在节点树里），按来源片段的变体补回。
 *
 * 返回补回的节点数；幂等（已有属性的不再处理）。
 */
export function repairNavPlaceholders(project: Project): number {
  let count = 0;
  const variantOf = (fragmentId: string): string | null => {
    const fragment = getFragment(fragmentId);
    if (!fragment) return null;
    const match = /data-wp-nav="([a-z]+)"/.exec(fragment.templateHtml);
    return match ? match[1] : null;
  };
  const walk = (node: Node, inherited: string | null): void => {
    if (node.kind === 'text') return;
    // sourceFragmentId 只标在展开根上，变体沿子树继承
    const want = (node.sourceFragmentId ? variantOf(node.sourceFragmentId) : null) ?? inherited;
    for (const child of node.children ?? []) {
      if (
        want &&
        child.kind === 'element' &&
        child.tag === 'nav' &&
        (child.children?.length ?? 0) === 0 &&
        !child.attrs['data-wp-nav']
      ) {
        child.attrs['data-wp-nav'] = want;
        count += 1;
      }
      walk(child, want);
    }
  };
  for (const page of project.pages) walk(page.root, null);
  return count;
}

/** 展开旧实例要用到的外部表：组件注册表 + 设备档（渲染上下文要按档位算样式） */
export interface LegacyRepairContext {
  componentTable: ComponentTypeRegistry;
  devices: DeviceBreakpoint[];
}

/**
 * 旧数据迁移：历史工程里的「片段实例」内部元素不可点选，加载时原地展开成普通节点树。
 * 展开结果与实例渲染同源（同一份模板 + 已填参数 + 已放入 slot 的子节点），视觉不变。
 *
 * 返回被展开的实例数；幂等（展开后的节点不再带 `fragment`）。
 */
export function expandLegacyInstances(project: Project, ctx: LegacyRepairContext): number {
  let count = 0;
  const renderCtx: RenderContext = {
    mode: 'export',
    nav: project.nav,
    assets: project.assets,
    devices: ctx.devices,
    overrides: new Map()
  };
  /**
   * 自上而下走：实例节点自身会被模板整体替换，所以**先展开、不必再递归 children**
   * （模板里的节点不会有 `fragment`，递归它们只是白跑）；slot 内容会插进模板，
   * 那里的嵌套实例必须递归展开，否则展开结果里会残留旧实例。
   */
  const walk = (node: Node): Node => {
    if (node.kind === 'text') return node;

    if (node.fragment) {
      const fragment = getFragment(node.fragment.id);
      if (fragment) {
        const slotsHtml: Record<string, string> = {};
        for (const [name, list] of Object.entries(node.slots ?? {})) {
          slotsHtml[name] = list.map((child) => renderNode(walk(child), renderCtx)).join('');
        }
        const expanded = expandFragment(
          {
            id: fragment.id,
            templateHtml: fragment.templateHtml,
            scopeClass: fragment.scopeClass,
            params: fragment.params
          },
          node.props ?? {},
          slotsHtml,
          ctx.componentTable
        );
        if (expanded) {
          if (node.anim) expanded.anim = node.anim;
          count += 1;
          return expanded;
        }
      }
      // 片段查不到 / 展开失败：留着原节点，继续按普通节点递归
    }

    const copy: ElementNode = { ...node };
    if (copy.children) copy.children = copy.children.map(walk);
    if (copy.slots) {
      copy.slots = Object.fromEntries(Object.entries(copy.slots).map(([name, list]) => [name, list.map(walk)]));
    }
    return copy;
  };
  for (const page of project.pages) page.root = walk(page.root) as PageNode;
  return count;
}
