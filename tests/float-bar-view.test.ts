/** 悬浮工具条 View：按钮 / 菜单意图、定位夹取、插槽重建 */
import { describe, expect, it } from 'vitest';
import { FloatBarView, type FloatBarHost } from '../src/editor/ui/floatBar';

function makeHost(over: Partial<FloatBarHost> = {}) {
  const log: string[] = [];
  let selected: string | null = 'n1';
  const portal = document.createElement('div');
  const canvas = document.createElement('div');
  document.body.append(portal, canvas);

  const host: FloatBarHost = {
    t: (p) => p,
    portal: () => portal,
    canvas: () => canvas,
    selectedId: () => selected,
    canDrag: () => true,
    runAction: (action, nodeId) => log.push(`run:${action}@${nodeId}`),
    startDrag: (_e, nodeId) => log.push(`drag:${nodeId}`),
    openImageReplaceDialog: (nodeId) => log.push(`replace:${nodeId}`),
    openSaveFragmentDialog: (nodeId) => log.push(`save-frag:${nodeId}`),
    imageTarget: () => null,
    canSaveFragment: () => true,
    toast: (m) => log.push(`toast:${m}`),
    slotHtml: (where) => `<i data-slot="${where}"></i>`,
    mountSlot: (where) => log.push(`mount:${where}`),
    unmountSlot: (where) => log.push(`unmount:${where}`),
    ...over
  };
  return { host, log, portal, canvas, select: (id: string | null) => (selected = id) };
}

const click = (el: Element | null): void => (el as HTMLElement).click();

describe('FloatBarView', () => {
  it('工具条内置七个动作 + 插件插槽', () => {
    const { host } = makeHost();
    const bar = new FloatBarView(host).ensure();
    expect(bar.querySelectorAll('[data-float-action]')).toHaveLength(7);
    expect(bar.querySelector('[data-slot="float-bar"]')).not.toBeNull();
    expect(bar.hidden).toBe(true);
  });

  it('点按钮把动作连同当前选中报给宿主', () => {
    const { host, log } = makeHost();
    const view = new FloatBarView(host);
    const bar = view.ensure();
    click(bar.querySelector('[data-float-action="up"]'));
    click(bar.querySelector('[data-float-action="delete"]'));
    expect(log).toEqual(['mount:float-bar', 'run:up@n1', 'run:delete@n1']);
  });

  it('没选中时点按钮无动作', () => {
    const { host, log, select } = makeHost();
    select(null);
    const view = new FloatBarView(host);
    const bar = view.ensure();
    click(bar.querySelector('[data-float-action="up"]'));
    expect(log).toEqual(['mount:float-bar']);
  });

  it('拖动按钮不可拖时只提示，不启动拖拽', () => {
    const { host, log } = makeHost({ canDrag: () => false });
    const view = new FloatBarView(host);
    const bar = view.ensure();
    bar.querySelector('[data-float-action="move"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(log).toEqual(['mount:float-bar', 'toast:这个组件类型不允许拖动']);
  });

  it('可拖节点从工具条起拖', () => {
    const { host, log } = makeHost();
    const view = new FloatBarView(host);
    const bar = view.ensure();
    bar.querySelector('[data-float-action="move"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(log).toContain('drag:n1');
  });

  it('更多菜单：图片节点才有「更换图片」，点了走替换对话框', () => {
    const { host, log } = makeHost({ imageTarget: () => 'n1' });
    const view = new FloatBarView(host);
    const bar = view.ensure();
    click(bar.querySelector('[data-float-action="more"]'));
    const menu = document.querySelector('.wp-float-menu')!;
    expect(menu.querySelector('[data-menu-action="replace-image"]')).not.toBeNull();
    expect(menu.querySelector('[data-menu-action="save-fragment"]')).not.toBeNull();
    click(menu.querySelector('[data-menu-action="replace-image"]'));
    expect(log).toContain('replace:n1');
    expect(view.hasMenu).toBe(false);
  });

  it('非图片节点不出现「更换图片」', () => {
    const { host } = makeHost();
    const view = new FloatBarView(host);
    const bar = view.ensure();
    click(bar.querySelector('[data-float-action="more"]'));
    expect(document.querySelector('.wp-float-menu [data-menu-action="replace-image"]')).toBeNull();
  });

  it('点菜单外面收起菜单', () => {
    const { host } = makeHost();
    const view = new FloatBarView(host);
    const bar = view.ensure();
    click(bar.querySelector('[data-float-action="more"]'));
    expect(view.hasMenu).toBe(true);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(view.hasMenu).toBe(false);
  });

  it('重建工具条会先卸插槽再挂回（插件按钮不重复累积）', () => {
    const { host, log } = makeHost();
    const view = new FloatBarView(host);
    view.ensure();
    log.length = 0;
    view.rebuildBar();
    expect(log).toEqual(['unmount:float-bar', 'mount:float-bar']);
  });

  it('菜单开着时重建菜单会在同一锚点重开', () => {
    const { host } = makeHost();
    const view = new FloatBarView(host);
    const bar = view.ensure();
    click(bar.querySelector('[data-float-action="more"]'));
    view.rebuildMenu();
    expect(view.hasMenu).toBe(true);
  });

  it('没选中时定位把工具条藏起来', () => {
    const { host, select } = makeHost();
    select(null);
    const view = new FloatBarView(host);
    const bar = view.ensure();
    bar.hidden = false;
    view.position();
    expect(bar.hidden).toBe(true);
  });

  it('元素在可视区内时定位到元素右上方，并夹进滚动容器', () => {
    const { host, canvas, select } = makeHost();
    select('n1');
    const scroller = document.createElement('div');
    scroller.className = 'wp-stage-scroll';
    const el = document.createElement('div');
    el.dataset.wpId = 'n1';
    scroller.append(el);
    canvas.append(scroller);
    el.getBoundingClientRect = () => ({ top: 300, bottom: 360, left: 100, right: 400, width: 300, height: 60 }) as DOMRect;
    scroller.getBoundingClientRect = () =>
      ({ top: 10, bottom: 700, left: 0, right: 800, width: 800, height: 690 }) as DOMRect;

    const view = new FloatBarView(host);
    const bar = view.ensure();
    // jsdom 不做布局：手动给尺寸，定位逻辑才有输入
    Object.defineProperty(bar, 'offsetWidth', { value: 240, configurable: true });
    Object.defineProperty(bar, 'offsetHeight', { value: 40, configurable: true });

    view.position();
    expect(bar.hidden).toBe(false);
    expect(bar.style.top).toBe('254px'); // 元素上方 6px
    expect(bar.style.left).toBe('160px'); // 右对齐元素右缘
  });

  it('removeBar 之后可以再 ensure 出来；destroy 解绑文档监听', () => {
    const { host } = makeHost();
    const view = new FloatBarView(host);
    const bar = view.ensure();
    view.removeBar();
    expect(bar.isConnected).toBe(false);
    const again = view.ensure();
    expect(again).not.toBe(bar);
    expect(again.isConnected).toBe(true);
    view.destroy();
    expect(again.isConnected).toBe(false);
  });
});
