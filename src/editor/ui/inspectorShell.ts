import type { AssetMeta, ElementNode } from '../model/types';
import type { SlotContext, SlotItem } from '../core/slots';
import type { BuiltinFragment } from '../fragments/registry';
import {
  elementInspectorHtml,
  elementPropsInspectorHtml,
  emptyInspectorHtml,
  inspectorTabsHtml,
  pluginInspectorHtml
} from './inspector';
import { escapeAttr } from '../util/escape';

/** 检查器外壳需要宿主提供的能力：读状态、拿各段 HTML、把绑定交回宿主 */
export interface InspectorShellHost<E> {
  t(path: string, params?: Record<string, string | number>): string;
  /** 右侧检查器容器 */
  inspectorEl(): HTMLElement;
  /** 插件注册的页签（`plugin:<id>`） */
  pluginTabs(): Array<SlotItem<E>>;
  slotContext(where: string): SlotContext<E>;
  mountSlot(where: string, el: HTMLElement | null): void;
  unmountSlot(where: string): void;
  /** 当前选中节点（非元素返回 null） */
  selectedNode(): ElementNode | null;
  assets(): Record<string, AssetMeta>;
  /** 带媒体条件的档位，出现在隐藏勾选框里 */
  breakpoints(): Array<{ id: string; label: string; width: number; range: string }>;
  /** 全部设备档位，用来发现类名里已经写了 `sm:hidden` 的冲突 */
  allBreakpoints(): Array<{ id: string }>;
  breakpointLabel(id: string): string;
  /** 该节点能否换图（解析出图片目标即可换） */
  canReplaceImage(nodeId: string): boolean;
  deinteractedNoticeHtml(node: ElementNode): string;
  saveFragmentEnabled(): boolean;
  attrsPanelHtml(node: ElementNode): string;
  classPanelHtml(node: ElementNode): string;
  cssPanelHtml(node: ElementNode): string;
  textPanelHtml(node: ElementNode): string;
  bindAttrsPanel(node: ElementNode): void;
  /** 外观页签的其余字段绑定（样式 / 类名 / 字段 / 图片区） */
  bindElementPanels(node: ElementNode, fragment: BuiltinFragment | null): void;
  fragmentOf(node: ElementNode): BuiltinFragment | null;
  fragmentName(fragmentId: string): string | null;

  tab(): string;
  setTab(next: string): void;
  tabManual(): boolean;
  markTabManual(): void;
  lastInspectedId(): string | null;
  setLastInspectedId(id: string | null): void;
}

/**
 * 检查器外壳：决定「哪个页签 / 渲染什么外壳 / 怎么绑」。
 * 面板内容仍在宿主侧生成（`classPanelHtml` 等），这里只做编排，避免把模型拖进 UI 层。
 */
export class InspectorShell<E> {
  constructor(private readonly host: InspectorShellHost<E>) {}

  render(): void {
    const host = this.host;
    host.unmountSlot('inspector-tab');
    const element = host.selectedNode();
    // 选中对象变了才自动切页签；用户手动选过页签后，重绘不会把人弹回元素页
    if (this.selectionChanged()) {
      if (!host.tabManual()) host.setTab('element');
      else if ((host.tab() === 'element' || host.tab() === 'props') && !element) host.setTab('element');
      host.setLastInspectedId(element ? element.id : null);
    }

    const tabs = this.tabsHtml(Boolean(element));
    const pluginTab = host.pluginTabs().find((item) => `plugin:${item.id}` === host.tab());
    if (pluginTab?.tab) {
      if (pluginTab.tab.needsSelection && !element) {
        host.setTab('element');
      } else {
        host.inspectorEl().innerHTML = pluginInspectorHtml({
          t: (path, params) => host.t(path, params),
          label: pluginTab.tab.label,
          elementTag: element ? element.tag : null,
          tabs,
          slotItemHtml: `<span class="wp-slot-item" data-slot-item="${escapeAttr(pluginTab.id)}" style="display:contents">${pluginTab.tab.body(
            host.slotContext('inspector-tab')
          )}</span>`
        });
        this.bindTabs(true);
        host.mountSlot('inspector-tab', host.inspectorEl().querySelector<HTMLElement>('#wp-insp-plugin-body'));
        return;
      }
    }

    if (!element) {
      host.setTab('element');
      host.inspectorEl().innerHTML = emptyInspectorHtml({ t: (path, params) => host.t(path, params), tabs });
      this.bindTabs(false);
      return;
    }

    // 属性页签：只写 HTML 标签属性，与「元素设置」的样式面板互不越界
    if (host.tab() === 'props') {
      host.inspectorEl().innerHTML = elementPropsInspectorHtml({
        t: (path, params) => host.t(path, params),
        node: element,
        sourceFragmentName: this.sourceFragmentName(element),
        tabs,
        attrsPanel: host.attrsPanelHtml(element)
      });
      this.bindTabs(true);
      host.bindAttrsPanel(element);
      return;
    }

    const fragment = host.fragmentOf(element);
    host.inspectorEl().innerHTML = elementInspectorHtml({
      t: (path, params) => host.t(path, params),
      node: element,
      fragment: fragment ? { params: fragment.params, slots: fragment.slots } : null,
      sourceFragmentName: this.sourceFragmentName(element),
      asset: element.assetId ? host.assets()[element.assetId] ?? null : null,
      features: { saveFragment: host.saveFragmentEnabled() },
      breakpoints: host.breakpoints(),
      classHiddenBpIds: host
        .allBreakpoints()
        .map((device) => device.id)
        .filter((id) => element.classList.includes(`${id}:hidden`)),
      breakpointLabel: (bp) => host.breakpointLabel(bp),
      imageReplaceable: host.canReplaceImage(element.id),
      deinteractedNotice: element.deinteracted ? host.deinteractedNoticeHtml(element) : '',
      tabs,
      classPanel: host.classPanelHtml(element),
      cssPanel: host.cssPanelHtml(element),
      textPanel: host.textPanelHtml(element)
    });

    this.bindTabs(true);
    host.bindElementPanels(element, fragment);
  }

  private selectionChanged(): boolean {
    const element = this.host.selectedNode();
    return (element ? element.id : null) !== this.host.lastInspectedId();
  }

  private sourceFragmentName(node: ElementNode): string | null {
    if (!node.sourceFragmentId) return null;
    return this.host.fragmentName(node.sourceFragmentId) ?? node.sourceFragmentId;
  }

  private tabsHtml(hasElement: boolean): string {
    const host = this.host;
    return inspectorTabsHtml({
      t: (path, params) => host.t(path, params),
      activeTab: host.tab(),
      hasElement,
      showPage: false,
      showTheme: false,
      pluginTabs: host.pluginTabs().map((item) => ({
        id: item.id,
        label: item.tab!.label,
        title: item.tab!.title ?? item.tab!.label,
        needsSelection: Boolean(item.tab!.needsSelection)
      }))
    });
  }

  bindTabs(hasElement: boolean): void {
    const host = this.host;
    for (const button of host.inspectorEl().querySelectorAll<HTMLButtonElement>('[data-insp-tab]')) {
      button.addEventListener('click', () => {
        const next = button.dataset.inspTab ?? '';
        if ((next === 'element' || next === 'props') && !hasElement) return;
        const pluginTab = host.pluginTabs().find((item) => `plugin:${item.id}` === next);
        if (next !== 'theme' && next !== 'element' && next !== 'props' && !pluginTab) return;
        if (pluginTab?.tab?.needsSelection && !hasElement) return;
        if (host.tab() === next) return;
        host.setTab(next);
        host.markTabManual();
        this.render();
      });
    }
  }
}
