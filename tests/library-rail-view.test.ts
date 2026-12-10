/** 左栏交互 View：三类输入（指针 / 点击 / 键盘）归一成同一组意图 */
import { describe, expect, it } from 'vitest';
import { LibraryRailView, type LibraryRailActions } from '../src/editor/ui/libraryRail';

function makeActions(over: Partial<LibraryRailActions> = {}): LibraryRailActions & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    currentParentId: () => 'root1',
    insertFragment: (id, parent) => log.push(`frag:${id}@${parent}`),
    insertComponent: (type, parent) => log.push(`comp:${type}@${parent}`),
    insertElement: (tag, parent) => log.push(`el:${tag}@${parent}`),
    insertAsset: (id) => log.push(`asset:${id}`),
    deleteFragment: (id) => log.push(`del-frag:${id}`),
    deleteAsset: (id) => log.push(`del-asset:${id}`),
    openAssetPicker: () => log.push('picker'),
    runPanelButton: (p, b) => log.push(`btn:${p}::${b}`),
    toggleCategory: (id) => log.push(`cat:${id}`),
    openPasteDialog: () => log.push('paste'),
    filterFragments: (q) => log.push(`filter:${q}`),
    activatePanel: (id, wasActive) => log.push(`tab:${id}${wasActive ? ':collapse' : ''}`),
    isRailCollapsed: () => false,
    activePanelId: () => 'library',
    startComponentDrag: (_e, type) => log.push(`drag-comp:${type}`),
    startFragmentDrag: (_e, id) => log.push(`drag-frag:${id}`),
    ...over
  };
}

/** 复刻 rail.render() 产出的持久容器骨架 */
function makeRoot(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `
    <nav id="wp-rail-tabs">
      <button type="button" data-panel-tab="library"></button>
      <button type="button" data-panel-tab="assets"></button>
    </nav>
    <input id="wp-search" type="search">
    <button id="wp-rail-paste" type="button">粘贴</button>
    <div id="wp-frag-list">
      <div data-fragment="hero"><span class="wp-frag-name">英雄区</span><span class="wp-frag-thumb"><svg></svg></span>
        <button data-frag-del="hero">×</button></div>
      <div data-component="card"><span class="wp-comp-name">卡片</span></div>
      <div data-asset="a1"><button data-asset-del="a1">×</button></div>
      <button id="wp-asset-upload">上传</button>
      <button data-panel-btn="site::theme">主题</button>
      <div data-cat-toggle="basic">基础</div>
      <button data-element="section">section</button>
      <form class="wp-el-form"><input id="wp-el-tag" value="figure"><button id="wp-el-insert">插入</button></form>
    </div>`;
  document.body.append(root);
  return root;
}

describe('LibraryRailView', () => {
  it('点片段卡片插入到当前父节点', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-fragment="hero"]')!.click();
    expect(actions.log).toEqual(['frag:hero@root1']);
    view.dispose();
  });

  it('点删除按钮不触发插入（stopPropagation 生效）', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-frag-del]')!.click();
    expect(actions.log).toEqual(['del-frag:hero']);
    view.dispose();
  });

  it('面板按钮 / 分类 / 素材删除 / 上传各走各的意图', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-panel-btn]')!.click();
    root.querySelector<HTMLElement>('[data-cat-toggle]')!.click();
    root.querySelector<HTMLElement>('[data-asset-del]')!.click();
    root.querySelector<HTMLElement>('#wp-asset-upload')!.click();
    root.querySelector<HTMLElement>('[data-asset="a1"]')!.click();
    expect(actions.log).toEqual(['btn:site::theme', 'cat:basic', 'del-asset:a1', 'picker', 'asset:a1']);
    view.dispose();
  });

  it('自建元素：读输入框标签名插入并清空输入', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('#wp-el-insert')!.click();
    expect(actions.log).toEqual(['el:figure@root1']);
    expect(root.querySelector<HTMLInputElement>('#wp-el-tag')!.value).toBe('');
    view.dispose();
  });

  it('点预设标签插入；点组件卡片插入组件', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-element="section"]')!.click();
    root.querySelector<HTMLElement>('[data-component="card"]')!.click();
    expect(actions.log).toEqual(['el:section@root1', 'comp:card@root1']);
    view.dispose();
  });

  it('键盘 Enter / Space 与点击等价；其它键不响应', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    const card = root.querySelector<HTMLElement>('[data-fragment="hero"]')!;
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    root.querySelector<HTMLElement>('[data-asset="a1"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true })
    );
    expect(actions.log).toEqual(['frag:hero@root1', 'asset:a1']);
    view.dispose();
  });

  it('指针按下片段 / 组件分别起拖，且带上卡片名称与图标', () => {
    const root = makeRoot();
    const seen: string[] = [];
    const actions = makeActions({
      startFragmentDrag: (_e, id, label, icon) => seen.push(`frag:${id}:${label}:${Boolean(icon)}`),
      startComponentDrag: (_e, type, label) => seen.push(`comp:${type}:${label}`)
    });
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-fragment="hero"]')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true })
    );
    root.querySelector<HTMLElement>('[data-component="card"]')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true })
    );
    expect(seen).toEqual(['frag:hero:英雄区:true', 'comp:card:卡片']);
    view.dispose();
  });

  it('图标条点已展开的面板报 collapse，点别的面板报切换', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-panel-tab="library"]')!.click();
    root.querySelector<HTMLElement>('[data-panel-tab="assets"]')!.click();
    expect(actions.log).toEqual(['tab:library:collapse', 'tab:assets']);
    view.dispose();
  });

  it('搜索框输入即过滤；粘贴按钮开对话框', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);

    const search = root.querySelector<HTMLInputElement>('#wp-search')!;
    search.value = '按钮';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLElement>('#wp-rail-paste')!.click();
    expect(actions.log).toEqual(['filter:按钮', 'paste']);
    view.dispose();
  });

  it('重复 bind 不累积监听（同一事件只报一次）', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);
    view.bind(root, actions);

    root.querySelector<HTMLElement>('[data-fragment="hero"]')!.click();
    expect(actions.log).toEqual(['frag:hero@root1']);
    view.dispose();
  });

  it('dispose 后监听全部解绑', () => {
    const root = makeRoot();
    const actions = makeActions();
    const view = new LibraryRailView();
    view.bind(root, actions);
    expect(view.teardownCount).toBeGreaterThan(0);
    view.dispose();

    root.querySelector<HTMLElement>('[data-fragment="hero"]')!.click();
    expect(actions.log).toEqual([]);
  });
});
