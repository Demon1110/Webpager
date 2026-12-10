/**
 * 「图标」左栏面板（DOM 层）。
 *
 * 与 `plugins/icons/index.ts` 的分工：这里只管界面与交互（浏览、过滤、预览、尺寸/颜色、点选插入），
 * 网络在 `api.ts`，写工程（素材库 + 节点）由 `onInsert` 回调负责。
 *
 * 两种取图模式：
 * - **集合浏览**（默认）：打开面板就把该集合**全部图标名**拉下来（`/collection?prefix=mdi`，只有名字），
 *   先显示一屏；输入框改成**本地过滤**，不再发搜索请求，按屏补拉图形主体。
 * - **全部集合**（`prefix === ''`）：没有名字可列，退回 Iconify 的服务端搜索（输入即搜）。
 *
 * 一个实现细节值得写下来：左栏每次重绘都是 `innerHTML` 重建（`ui/rail.ts` 的 `pending` 机制），
 * 所以 `createIconPanel()` 只建一次 DOM、由插件持有它，重绘时把同一个节点重新 append 进出，
 * 浏览位置、过滤词、已加载的那一屏都自然保留——不用自己维护「回填」逻辑。
 */
import type { IconifyClient, IconifyIcon } from './api';

export interface IconCollectionTab {
  /** 集合前缀，`''` 表示不限定 */
  id: string;
  label: string;
}

/** 颜色候选：写进 `classList` 的 Tailwind `text-*` 类；`id: ''` = 不设置，跟随父级文字色 */
export interface IconColorClass {
  id: string;
  label: string;
}

export interface IconPanelOptions {
  client: IconifyClient;
  collections: IconCollectionTab[];
  sizes: number[];
  defaultSize: number;
  colorClasses: IconColorClass[];
  defaultColorClass: string;
  /** 一屏显示多少个，默认 48 */
  limit: number;
  /** 默认浏览哪个集合，默认 `mdi` */
  defaultPrefix: string;
  onInsert(id: string, options: { size: number; colorClass: string }): Promise<string | null>;
  /**
   * 按下图标时开始一次拖拽（点一下仍然是插入）。
   * ghost 只显示图标名，不传预览图（那个字符串会被当成标记插进 DOM，拖起来会看到一堆代码）。
   */
  onDragStart?(event: PointerEvent, id: string): void;
}

export interface IconPanelHandle {
  element: HTMLElement;
  /** 供命令 / 快捷入口把焦点放进搜索框 */
  focus(): void;
  /** 首次挂到左栏时调用：按需拉一次默认集合的名字表（不重复请求） */
  ensureLoaded(): void;
  /** 当前选的尺寸 / 颜色类（拖拽落点由外部异步插入时读它） */
  size(): number;
  colorClass(): string;
}

const FILTER_DEBOUNCE = 200;
/** 预览统一按这个尺寸画，插入时再按用户选的尺寸重新生成 */
const PREVIEW_SIZE = 26;

export function createIconPanel(options: IconPanelOptions): IconPanelHandle {
  const { client } = options;
  const limit = Math.max(1, options.limit);
  const state = {
    prefix: options.defaultPrefix,
    /** 当前集合的全部图标名（浏览模式的数据源，含别名） */
    names: [] as string[],
    /** 集合的真实图标数（文案用；别名不计入） */
    total: 0,
    /** 过滤后命中的名字（未过滤时 = names） */
    matched: [] as string[],
    /** 已显示到第几个 */
    shown: 0,
    query: '',
    size: options.defaultSize,
    colorClass: options.defaultColorClass,
    icons: [] as IconifyIcon[],
    seq: 0,
    busy: false,
    loaded: false
  };

  const root = document.createElement('div');
  root.className = 'wp-icons';
  root.innerHTML = template(options);
  const search = root.querySelector<HTMLInputElement>('.wp-icons-search')!;
  const collection = root.querySelector<HTMLSelectElement>('.wp-icons-set')!;
  const sizeSelect = root.querySelector<HTMLSelectElement>('.wp-icons-size')!;
  const colorSelect = root.querySelector<HTMLSelectElement>('.wp-icons-color')!;
  const status = root.querySelector<HTMLElement>('.wp-icons-status')!;
  const grid = root.querySelector<HTMLElement>('.wp-icons-grid')!;
  const more = root.querySelector<HTMLButtonElement>('.wp-icons-more')!;

  const setStatus = (text: string, tone: 'idle' | 'error' | 'ok' = 'idle'): void => {
    status.textContent = text;
    status.dataset.tone = tone;
  };

  const setBusy = (busy: boolean): void => {
    state.busy = busy;
    if (busy) root.dataset.busy = 'true';
    else delete root.dataset.busy;
  };

  const toggleMore = (rest: number): void => {
    more.hidden = rest <= 0;
    if (rest > 0) more.textContent = `再显示 ${Math.min(rest, limit)} 个（还剩 ${rest} 个）`;
  };

  const paint = (icons: IconifyIcon[]): void => {
    state.icons = icons;
    grid.replaceChildren(
      ...icons.map((icon) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'wp-icons-item';
        button.dataset.icon = icon.id;
        button.draggable = false;
        button.title = `${icon.id} · 点击插入，拖到画布指定位置`;
        button.setAttribute('aria-label', `插入图标 ${icon.id}`);
        const img = document.createElement('img');
        img.src = client.dataUri(icon, { size: PREVIEW_SIZE });
        img.alt = '';
        // 预览是 data URI：允许浏览器原生拖动会拖出一个「图片文件」，
        // 落在画布/素材区就可能被当成一张空素材。拖动由下面的指针手势接管。
        img.draggable = false;
        img.decoding = 'async';
        img.loading = 'lazy';
        button.append(img);
        return button;
      })
    );
  };

  /** 浏览模式：按 `matched` + `shown` 取一屏，只补拉还没缓存的图形 */
  const paintSlice = async (): Promise<void> => {
    const seq = ++state.seq;
    const visible = state.matched.slice(0, state.shown);
    if (!visible.length) {
      paint([]);
      toggleMore(0);
      return;
    }
    setBusy(true);
    try {
      const icons = await client.icons(
        visible.map((name) => `${state.prefix}:${name}`)
      );
      if (seq !== state.seq) return;
      paint(icons);
      toggleMore(state.matched.length - state.shown);
      const head = state.query
        ? `「${state.query}」命中 ${state.matched.length} 个`
        : `${state.prefix} 共 ${state.total.toLocaleString()} 个图标`;
      setStatus(`${head} · 已显示 ${icons.length} 个`, icons.length ? 'ok' : 'idle');
      if (!icons.length) setStatus(`${head}，但没有取到图形，换个词或点「重试」`, 'error');
    } catch (error) {
      if (seq !== state.seq) return;
      paint([]);
      setStatus(`加载图标失败：${messageOf(error)}。检查网络或代理后重试`, 'error');
    } finally {
      if (seq === state.seq) setBusy(false);
    }
  };

  /** 本地过滤：不发网络请求，纯数组筛 */
  const applyFilter = (): void => {
    const query = state.query.trim().toLowerCase();
    state.matched = query
      ? state.names.filter((name) => name.includes(query) || `${state.prefix}:${name}`.includes(query))
      : state.names;
    state.shown = Math.min(limit, state.matched.length);
    if (!state.matched.length) {
      paint([]);
      toggleMore(0);
      setStatus(`「${state.query.trim()}」在 ${state.prefix} 里没有匹配（共 ${state.total.toLocaleString()} 个图标）`, 'error');
      return;
    }
    void paintSlice();
  };

  const loadCollection = async (prefix: string): Promise<void> => {
    const seq = ++state.seq;
    state.names = [];
    state.total = 0;
    state.matched = [];
    state.shown = 0;
    paint([]);
    toggleMore(0);
    if (!prefix) {
      state.loaded = false;
      setStatus('「全部集合」下直接输入关键字搜索；选具体集合可浏览它的全部图标');
      return;
    }
    setBusy(true);
    setStatus(`正在加载 ${prefix} 的全部图标…`);
    try {
      const list = await client.collection(prefix);
      if (seq !== state.seq) return;
      state.names = list.names;
      state.total = list.total;
      state.loaded = true;
      applyFilter();
    } catch (error) {
      if (seq !== state.seq) return;
      state.loaded = false;
      setStatus(`加载 ${prefix} 失败：${messageOf(error)}。检查网络或代理后重试`, 'error');
    } finally {
      if (seq === state.seq) setBusy(false);
    }
  };

  /** `全部集合` 模式：没有名字表，走服务端搜索 */
  const runServerSearch = async (): Promise<void> => {
    const query = state.query.trim();
    const seq = ++state.seq;
    if (!query) {
      paint([]);
      toggleMore(0);
      setStatus('「全部集合」下直接输入关键字搜索；选具体集合可浏览它的全部图标');
      return;
    }
    setBusy(true);
    setStatus(`正在搜索「${query}」…`);
    try {
      const result = await client.search(query, { limit });
      if (seq !== state.seq) return;
      if (!result.ids.length) {
        paint([]);
        toggleMore(0);
        setStatus(`没找到「${query}」的图标：换个词试试`, 'error');
        return;
      }
      const icons = await client.icons(result.ids);
      if (seq !== state.seq) return;
      paint(icons);
      toggleMore(0);
      const more = result.total > result.ids.length ? `，共 ${result.total} 个` : '';
      setStatus(`显示 ${icons.length} 个${more} · 点一下插入`, 'ok');
    } catch (error) {
      if (seq !== state.seq) return;
      paint([]);
      toggleMore(0);
      setStatus(`搜索失败：${messageOf(error)}。检查网络或代理后重试`, 'error');
    } finally {
      if (seq === state.seq) setBusy(false);
    }
  };

  const refresh = (): void => {
    if (state.prefix) {
      if (!state.loaded) void loadCollection(state.prefix);
      else applyFilter();
    } else {
      void runServerSearch();
    }
  };

  const insert = async (id: string): Promise<void> => {
    if (state.busy) return;
    setBusy(true);
    setStatus(`正在插入 ${id}…`);
    try {
      const nodeId = await options.onInsert(id, { size: state.size, colorClass: state.colorClass });
      setStatus(nodeId ? `已插入 ${id}` : `插入失败：${id}`, nodeId ? 'ok' : 'error');
    } catch (error) {
      setStatus(`插入失败：${messageOf(error)}`, 'error');
    } finally {
      setBusy(false);
      search.focus();
    }
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  const scheduleFilter = (delay: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, delay);
  };

  search.addEventListener('input', () => {
    state.query = search.value;
    scheduleFilter(FILTER_DEBOUNCE);
  });
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    state.query = search.value;
    refresh();
  });
  collection.addEventListener('change', () => {
    state.prefix = collection.value;
    state.loaded = false;
    void loadCollection(state.prefix);
  });
  sizeSelect.addEventListener('change', () => {
    state.size = Number(sizeSelect.value) || options.defaultSize;
  });
  colorSelect.addEventListener('change', () => {
    state.colorClass = colorSelect.value;
    // 只影响「之后插入的图标」：预览恒用 currentColor，已插入的图标改它自己的 class / color 就行
  });
  more.addEventListener('click', () => {
    state.shown = Math.min(state.shown + limit, state.matched.length);
    void paintSlice();
  });
  // 事件委托：网格会被整体替换，逐个绑监听会随图标数量上涨。
  // 同一个手势既可能是「点一下插入」，也可能是「拖到画布」：按下就开始拖（移动超过 4px 才算），
  // 松手时没动过才当成点击——否则拖完会多插一个。
  let press: { id: string; x: number; y: number; moved: boolean } | null = null;
  grid.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-icon]');
    const id = button?.dataset.icon;
    if (!id || !options.onDragStart) return;
    press = { id, x: event.clientX, y: event.clientY, moved: false };
    options.onDragStart(event, id);
  });
  const trackMove = (event: PointerEvent): void => {
    if (!press || press.moved) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) press.moved = true;
  };
  const releasePress = (): void => {
    const current = press;
    // click 会在 pointerup 之后同步派发，这里等一拍再清，好让 click 知道「这次是拖不是点」
    setTimeout(() => {
      if (press === current) press = null;
    }, 0);
  };
  window.addEventListener('pointermove', trackMove);
  window.addEventListener('pointerup', releasePress);
  window.addEventListener('pointercancel', releasePress);

  grid.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-icon]');
    const id = button?.dataset.icon;
    if (!id) return;
    if (press?.moved) return; // 刚才是拖动，落点由画布那边处理
    void insert(id);
  });

  return {
    element: root,
    focus() {
      search.focus();
      search.select();
    },
    ensureLoaded() {
      if (state.loaded || state.prefix === '') return;
      void loadCollection(state.prefix);
    },
    size: () => state.size,
    colorClass: () => state.colorClass
  };
}

function template(options: IconPanelOptions): string {
  const collections = options.collections
    .map(
      (tab) =>
        `<option value="${escapeAttr(tab.id)}"${tab.id === options.defaultPrefix ? ' selected' : ''}>${escapeHtml(tab.label)}</option>`
    )
    .join('');
  const sizes = options.sizes
    .map(
      (size) =>
        `<option value="${size}"${size === options.defaultSize ? ' selected' : ''}>${size}px</option>`
    )
    .join('');
  // 颜色只给 Tailwind 类，不写内联样式：默认就是「不设置」，图标跟随父级文字色
  const colors = options.colorClasses
    .map(
      (item) =>
        `<option value="${escapeAttr(item.id)}"${item.id === options.defaultColorClass ? ' selected' : ''}>${escapeHtml(item.label)}</option>`
    )
    .join('');
  return `
    <div class="wp-icons-head">
      <input class="wp-icons-search" type="search" placeholder="过滤图标名（如 arrow、home）" aria-label="过滤图标" autocomplete="off" spellcheck="false" />
      <select class="wp-icons-set" aria-label="图标集合">${collections}</select>
    </div>
    <div class="wp-icons-opts">
      <label>尺寸<select class="wp-icons-size" aria-label="插入尺寸">${sizes}</select></label>
      <label class="wp-icons-color-wrap">颜色<select class="wp-icons-color" aria-label="图标颜色类">${colors}</select></label>
    </div>
    <p class="wp-icons-status" role="status" aria-live="polite" data-tone="idle">正在准备图标…</p>
    <div class="wp-icons-grid" role="group" aria-label="图标结果"></div>
    <button class="wp-btn wp-btn--ghost wp-icons-more" type="button" hidden>再显示一些</button>
  `;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/"/g, '&quot;');
}