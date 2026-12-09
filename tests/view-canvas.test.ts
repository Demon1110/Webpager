/**
 * 画布视图单测：宿主给数据（HTML / 统计 / 样式文本），视图负责落 DOM。
 * 用假 host 直接跑，不需要 renderNode、Tailwind 运行时或整个 EditorApp。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ThemeScheme } from '../src/editor/model/theme';
import { CanvasView, type CanvasFrame, type CanvasHost, type CanvasPayload } from '../src/editor/ui/canvas';

interface Options {
  payload?: Partial<CanvasPayload>;
  selected?: string | null;
  revealed?: string | null;
  scheme?: ThemeScheme;
  previewDark?: boolean;
  frame?: CanvasFrame;
}

function harness(options: Options = {}) {
  const state = {
    selected: options.selected ?? null,
    revealed: options.revealed ?? null,
    applied: [] as string[][],
    marked: [] as string[],
    afterRender: 0
  };
  const payload: CanvasPayload = {
    html: '<section data-wp-id="n1">首页</section><div data-wp-id="n2" class="hero">区块</div>',
    classNames: ['hero'],
    overrideCss: '.wp-n-1{color:red}',
    pageCss: '.hero{padding:1rem}',
    stats: { nodes: 7, classTotal: 12, classActive: 9, unresolved: ['foo', 'bar'] },
    ...options.payload
  };

  const host: CanvasHost = {
    t: (path, params) =>
      params && 'count' in params && 'active' in params
        ? `${path}:${params.active}/${params.count}`
        : params && 'count' in params
          ? `${path}:${params.count}`
          : path,
    root: () => root,
    payload: () => payload,
    emptyHint: () => '<div class="wp-canvas-empty">空画布</div>',
    applyRuntimeClasses: (names) => state.applied.push(names),
    selectedId: () => state.selected,
    revealedId: () => state.revealed,
    markRevealed: (id) => {
      state.revealed = id;
      state.marked.push(id);
    },
    scheme: () => options.scheme ?? 'light',
    previewDark: () => options.previewDark ?? false,
    frame: () => options.frame ?? { id: 'auto', width: 0, height: 0, media: '' },
    afterRender: () => {
      state.afterRender += 1;
    }
  };

  const root = document.createElement('div');
  root.innerHTML = `
    <div class="wp-stage-scroll" id="wp-scroll">
      <div id="wp-canvas-frame"><div id="wp-canvas"></div></div>
    </div>
    <span id="wp-canvas-meta"></span><span id="wp-class-meta"></span>`;
  document.body.append(root);
  return { view: new CanvasView(host), root, state, payload };
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.head.querySelectorAll('#wp-overrides, #wp-page-styles').forEach((el) => el.remove());
});

describe('CanvasView', () => {
  it('把页面 HTML 落进 #wp-canvas，并交类名给运行时', () => {
    const { view, root, state } = harness();
    view.render();
    expect(root.querySelector('[data-wp-id="n1"]')?.textContent).toBe('首页');
    expect(state.applied).toEqual([['hero']]);
    expect(state.afterRender).toBe(1);
  });

  it('页面为空时渲染占位而不是空白', () => {
    const { view, root } = harness({ payload: { html: '' } });
    view.render();
    expect(root.querySelector('#wp-canvas .wp-canvas-empty')?.textContent).toBe('空画布');
  });

  it('两个样式标签只建一次，内容不变不重写', () => {
    const { view } = harness();
    view.render();
    const overrides = document.getElementById('wp-overrides') as HTMLStyleElement;
    expect(overrides.textContent).toBe('.wp-n-1{color:red}');
    expect(document.getElementById('wp-page-styles')?.textContent).toBe('.hero{padding:1rem}');

    view.render();
    expect(document.getElementById('wp-overrides')).toBe(overrides);
  });

  it('选中节点加 wp-selected，同一次选中不重复滚动', () => {
    const { view, root, state } = harness({ selected: 'n2' });
    view.render();
    expect(root.querySelector('[data-wp-id="n2"]')?.classList.contains('wp-selected')).toBe(true);
    expect(state.marked).toEqual(['n2']);

    view.render();
    expect(state.marked).toEqual(['n2']); // 已记过 revealed，不再滚第二次
  });

  it('统计写到两个 meta 位，未解析类名进 title', () => {
    const { view, root } = harness();
    view.render();
    expect(root.querySelector('#wp-canvas-meta')?.textContent).toBe('节点数:7');
    expect(root.querySelector('#wp-class-meta')?.textContent).toBe('类名生效数:9/12');
    const title = root.querySelector('#wp-class-meta')?.getAttribute('title') ?? '';
    expect(title).toContain('foo');
    expect(title).toContain('bar');
  });

  it('明暗预览改画布类，三种固定模式都按主题走', () => {
    const lightCanvas = harness({ scheme: 'light' });
    lightCanvas.view.applyScheme();
    expect(lightCanvas.root.querySelector('#wp-canvas')?.classList.contains('light')).toBe(true);

    document.body.innerHTML = '';
    const darkCanvas = harness({ scheme: 'dark' });
    darkCanvas.view.applyScheme();
    const canvas = darkCanvas.root.querySelector<HTMLElement>('#wp-canvas')!;
    expect(canvas.classList.contains('dark')).toBe(true);
    expect(canvas.dataset.wpScheme).toBe('dark');

    document.body.innerHTML = '';
    const switched = harness({ scheme: 'switch', previewDark: true });
    switched.view.applyScheme();
    expect(switched.root.querySelector('#wp-canvas')?.classList.contains('dark')).toBe(true);
  });

  it('档位标记与画布框尺寸跟设备走', () => {
    const { view, root } = harness({ frame: { id: 'tablet', width: 768, height: 1024, media: '(min-width: 768px)' } });
    view.applyBreakpoint();
    const canvas = root.querySelector<HTMLElement>('#wp-canvas')!;
    const frame = root.querySelector<HTMLElement>('#wp-canvas-frame')!;
    expect(canvas.dataset.wpBp).toBe('tablet');
    expect(frame.style.maxWidth).toBe('768px');
    expect(frame.style.minHeight).toBe('1024px');

    // 自适应档：无媒体条件就不落标记，宽度 100%
    const auto = harness();
    auto.view.applyBreakpoint();
    const autoCanvas = auto.root.querySelector<HTMLElement>('#wp-canvas')!;
    expect(autoCanvas.dataset.wpBp).toBeUndefined();
    expect(auto.root.querySelector<HTMLElement>('#wp-canvas-frame')?.style.maxWidth).toBe('100%');
  });

  it('画布骨架缺失时立刻报错', () => {
    const { view, root } = harness();
    root.querySelector('#wp-canvas')!.remove();
    expect(() => view.render()).toThrow(/画布缺少元素/);
  });

  describe('结构没变就不重写 DOM', () => {
    /** 数 #wp-canvas 的 innerHTML 被赋值几次 */
    function countWrites(root: HTMLElement) {
      const canvas = root.querySelector<HTMLElement>('#wp-canvas')!;
      const counter = { writes: 0 };
      // 记次数但仍走真实 setter，否则 DOM 不会真的解析出来
      const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;
      Object.defineProperty(canvas, 'innerHTML', {
        configurable: true,
        get: () => desc.get!.call(canvas) as string,
        set: (value: string) => {
          counter.writes += 1;
          desc.set!.call(canvas, value);
        }
      });
      return counter;
    }

    it('同一份 HTML 只写一次，节点对象保持不变', () => {
      const { view, root } = harness();
      const counter = countWrites(root);
      view.render();
      const node = root.querySelector('[data-wp-id="n1"]');
      view.render();
      expect(counter.writes).toBe(1);
      expect(root.querySelector('[data-wp-id="n1"]')).toBe(node);
    });

    it('只换选中时不重写，旧选中类要摘掉', () => {
      const { view, root, state } = harness({ selected: 'n2' });
      const counter = countWrites(root);
      view.render();
      expect(root.querySelector('[data-wp-id="n2"]')?.classList.contains('wp-selected')).toBe(true);

      state.selected = 'n1';
      view.render();
      expect(counter.writes).toBe(1);
      expect(root.querySelector('[data-wp-id="n1"]')?.classList.contains('wp-selected')).toBe(true);
      expect(root.querySelector('[data-wp-id="n2"]')?.classList.contains('wp-selected')).toBe(false);
    });

    it('结构真变了就整块替换，且不再走 innerHTML 赋值', () => {
      const { view, root, payload } = harness();
      view.render();
      const counter = countWrites(root);
      payload.html = '<p data-wp-id="n9">改了</p>';
      view.render();
      expect(root.querySelector('[data-wp-id="n9"]')?.textContent).toBe('改了');
      // 变成增量更新后：结构对不上时走 replaceChildren，不再整串写 innerHTML
      expect(counter.writes).toBe(0);
      expect(view.getLastPatch()?.mode).toBe('full');
    });

    it('只改一个节点的属性时保住其它节点对象（增量更新）', () => {
      const { view, root, payload } = harness();
      view.render();
      const keep = root.querySelector('[data-wp-id="n1"]')!;
      payload.html = '<section data-wp-id="n1" class="hero">首页</section><div data-wp-id="n2" class="hero">区块</div>';
      view.render();
      expect(root.querySelector('[data-wp-id="n1"]')).toBe(keep);
      expect(keep.getAttribute('class')).toBe('hero');
      expect(view.getLastPatch()?.mode).toBe('targeted');
    });

    it('样式文本变了但结构没变时，样式标签照样更新', () => {
      const { view, payload } = harness();
      view.render();
      payload.overrideCss = '.wp-n-1{color:blue}';
      view.render();
      expect(document.getElementById('wp-overrides')?.textContent).toBe('.wp-n-1{color:blue}');
    });
  });
});