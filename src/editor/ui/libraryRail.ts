/**
 * 左栏「片段库 / 素材 / 元素」面板的交互层（视图层）。
 *
 * 从 app.ts 的 `bindChrome` 抽出：整块委托挂在持久容器 `#wp-frag-list` 上，
 * 面板重绘只换 innerHTML、不换容器，所以监听只绑一次。
 *
 * 分工：
 * - 本 View 只做「DOM 事件 → 意图」，不碰工程数据；
 * - 插入 / 删除 / 拖拽启动等业务仍由 app.ts 的 actions 执行；
 * - 三种输入方式（指针按下、点击、键盘 Enter/Space）在这里归一成同一组意图，
 *   避免 app 里三份几乎相同的分支各写一遍。
 */
import { View } from './View';

/** View 向控制器发出的意图（每个都与 app.ts 的一个既有能力对应） */
export interface LibraryRailActions {
  /** 新节点插到哪儿：当前页面的根节点 */
  currentParentId(): string;
  insertFragment(fragmentId: string, containerId: string): void;
  insertComponent(componentType: string, containerId: string): void;
  insertElement(tag: string, containerId: string): void;
  insertAsset(assetId: string): void;
  deleteFragment(fragmentId: string): void;
  deleteAsset(assetId: string): void;
  openAssetPicker(): void;
  runPanelButton(panelId: string, buttonId: string): void;
  toggleCategory(categoryId: string): void;
  openPasteDialog(): void;
  filterFragments(query: string): void;
  /** 图标条切面板；`current` 表示点的是已展开的那个（由宿主决定收起） */
  activatePanel(panelId: string, wasActive: boolean): void;
  isRailCollapsed(): boolean;
  activePanelId(): string | null;
  /** 从卡片直接起拖：类型与图标由 View 从 DOM 读出 */
  startComponentDrag(event: PointerEvent, type: string, label: string, icon: string): void;
  startFragmentDrag(event: PointerEvent, fragmentId: string, label: string, icon: string): void;
}

/** 卡片上携带的可读信息：名称 + 缩略图标（拖拽预览用） */
function cardMeta(card: HTMLElement): { label?: string; icon?: string } {
  const label = card.querySelector<HTMLElement>('.wp-frag-name, .wp-comp-name')?.textContent?.trim() || undefined;
  const icon = card.querySelector<HTMLElement>('.wp-frag-thumb, .wp-comp-ico')?.innerHTML;
  return { label, icon };
}

export class LibraryRailView extends View<void, null> {
  constructor() {
    super(null);
  }

  /** 绑定左栏全部交互（容器持久，故只绑一次） */
  bind(root: HTMLElement, actions: LibraryRailActions): void {
    if (!this.root) this.mount(root);
    this.clearListeners();

    const list = root.querySelector<HTMLElement>('#wp-frag-list');
    if (list) {
      this.on(list, 'pointerdown', (event) => this.onPointerDown(event, actions));
      this.on(list, 'click', (event) => this.onClick(event, actions));
      this.on(list, 'keydown', (event) => this.onKeyDown(event, actions));
    }

    const paste = root.querySelector<HTMLElement>('#wp-rail-paste');
    if (paste) this.on(paste, 'click', () => actions.openPasteDialog());

    const tabs = root.querySelector<HTMLElement>('#wp-rail-tabs');
    if (tabs) {
      this.on(tabs, 'click', (event) => {
        const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-panel-tab]');
        if (!tab) return;
        const id = tab.dataset.panelTab!;
        actions.activatePanel(id, !actions.isRailCollapsed() && actions.activePanelId() === id);
      });
    }

    const search = root.querySelector<HTMLInputElement>('#wp-search');
    if (search) {
      this.on(search, 'input', () => actions.filterFragments(search.value));
    }
  }

  /** 指针按下：只有卡片（片段 / 组件）才起拖；删除按钮不参与 */
  private onPointerDown(event: PointerEvent, actions: LibraryRailActions): void {
    const target = event.target as HTMLElement;
    if (target.closest('[data-frag-del]')) return;
    const componentCard = target.closest<HTMLElement>('[data-component]');
    const card = componentCard ?? target.closest<HTMLElement>('[data-fragment]');
    if (!card) return;
    event.preventDefault();
    const { label, icon } = cardMeta(card);
    if (componentCard) {
      actions.startComponentDrag(event, componentCard.dataset.component!, label ?? '', icon ?? '');
      return;
    }
    actions.startFragmentDrag(event, card.dataset.fragment!, label ?? '', icon ?? '');
  }

  /** 点击：面板按钮 / 分类折叠 / 删除片段 / 删除素材 / 上传 / 插入 */
  private onClick(event: MouseEvent, actions: LibraryRailActions): void {
    const target = event.target as HTMLElement;

    const panelBtn = target.closest<HTMLElement>('[data-panel-btn]');
    if (panelBtn) {
      event.preventDefault();
      const [panelId, buttonId] = panelBtn.dataset.panelBtn!.split('::');
      actions.runPanelButton(panelId, buttonId);
      return;
    }
    const toggle = target.closest<HTMLElement>('[data-cat-toggle]');
    if (toggle) {
      event.preventDefault();
      actions.toggleCategory(toggle.dataset.catToggle!);
      return;
    }
    const del = target.closest<HTMLElement>('[data-frag-del]');
    if (del) {
      event.stopPropagation();
      actions.deleteFragment(del.dataset.fragDel!);
      return;
    }
    const assetDel = target.closest<HTMLElement>('[data-asset-del]');
    if (assetDel) {
      event.stopPropagation();
      actions.deleteAsset(assetDel.dataset.assetDel!);
      return;
    }
    if (target.closest('#wp-asset-upload')) {
      actions.openAssetPicker();
      return;
    }
    const assetTile = target.closest<HTMLElement>('[data-asset]');
    if (assetTile) {
      actions.insertAsset(assetTile.dataset.asset!);
      return;
    }
    const componentCard = target.closest<HTMLElement>('[data-component]');
    if (componentCard) {
      actions.insertComponent(componentCard.dataset.component!, actions.currentParentId());
      return;
    }

    const parentId = actions.currentParentId();
    const card = target.closest<HTMLElement>('[data-fragment]');
    if (!card) {
      // 自建元素：输入标签名插入 / 点预设标签插入
      if (target.closest('#wp-el-insert')) {
        const input = this.root?.querySelector<HTMLInputElement>('#wp-el-tag');
        if (input) {
          actions.insertElement(input.value, parentId);
          input.value = '';
        }
        return;
      }
      const elButton = target.closest<HTMLElement>('[data-element]');
      if (elButton) actions.insertElement(elButton.dataset.element!, parentId);
      return;
    }
    actions.insertFragment(card.dataset.fragment!, parentId);
  }

  /** 键盘：卡片与素材块按 Enter / Space 等价于点一下（WAI-ARIA 可操作列表） */
  private onKeyDown(event: KeyboardEvent, actions: LibraryRailActions): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target as HTMLElement;
    const asset = target.closest<HTMLElement>('[data-asset]');
    if (asset) {
      event.preventDefault();
      actions.insertAsset(asset.dataset.asset!);
      return;
    }
    const componentCard = target.closest<HTMLElement>('[data-component]');
    if (componentCard) {
      event.preventDefault();
      actions.insertComponent(componentCard.dataset.component!, actions.currentParentId());
      return;
    }
    const card = target.closest<HTMLElement>('[data-fragment]');
    if (!card) return;
    event.preventDefault();
    actions.insertFragment(card.dataset.fragment!, actions.currentParentId());
  }

  protected override onRender(): void {
    /* 面板由 rail.render() 出 HTML，本 View 只负责绑定 */
  }
}
