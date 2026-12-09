/**
 * 「图标」左栏面板（DOM 层）。
 *
 * 与 `plugins/icons/index.ts` 的分工：这里只管界面与交互（搜索、预览、尺寸/颜色、点选插入），
 * 网络在 `api.ts`，写工程（素材库 + 节点）由 `onInsert` 回调负责。
 *
 * 一个实现细节值得写下来：左栏每次重绘都是 `innerHTML` 重建（`ui/rail.ts` 的 `pending` 机制），
 * 所以 `createIconPanel()` 只建一次 DOM、由插件持有它，重绘时把同一个节点重新 append 进出，
 * 搜索框内容、结果网格、滚动位置都自然保留——不用自己维护「回填」逻辑。
 */
import type { IconifyClient, IconifyIcon } from './api';

export interface IconCollectionTab {
  /** 集合前缀，`''` 表示不限定 */
  id: string;
  label: string;
}

export interface IconPanelOptions {
  client: IconifyClient;
  collections: IconCollectionTab[];
  sizes: number[];
  defaultSize: number;
  defaultColor: string;
  /** 一次搜索展示多少个，默认 48 */
  limit: number;
  onInsert(id: string, options: { size: number; color: string }): Promise<string | null>;
}

export interface IconPanelHandle {
  element: HTMLElement;
  /** 供命令 / 快捷入口把焦点放进搜索框 */
  focus(): void;
}

const SEARCH_DEBOUNCE = 260;
/** 预览统一按这个尺寸画，插入时再按用户选的尺寸重新生成 */
const PREVIEW_SIZE = 26;

export function createIconPanel(options: IconPanelOptions): IconPanelHandle {
  const { client } = options;
  const state = {
    query: '',
    prefix: '',
    size: options.defaultSize,
    color: options.defaultColor,
    /** 当前这屏图标，换颜色时按它重画，不必重新搜索 */
    icons: [] as IconifyIcon[],
    seq: 0,
    busy: false
  };

  const root = document.createElement('div');
  root.className = 'wp-icons';
  root.innerHTML = template(options);
  const search = root.querySelector<HTMLInputElement>('.wp-icons-search')!;
  const collection = root.querySelector<HTMLSelectElement>('.wp-icons-set')!;
  const sizeSelect = root.querySelector<HTMLSelectElement>('.wp-icons-size')!;
  const colorInput = root.querySelector<HTMLInputElement>('.wp-icons-color')!;
  const status = root.querySelector<HTMLElement>('.wp-icons-status')!;
  const grid = root.querySelector<HTMLElement>('.wp-icons-grid')!;

  const setStatus = (text: string, tone: 'idle' | 'error' | 'ok' = 'idle'): void => {
    status.textContent = text;
    status.dataset.tone = tone;
  };

  const paint = (icons: IconifyIcon[]): void => {
    state.icons = icons;
    grid.replaceChildren(
      ...icons.map((icon) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'wp-icons-item';
        button.dataset.icon = icon.id;
        button.title = `${icon.id} · 点击插入`;
        button.setAttribute('aria-label', `插入图标 ${icon.id}`);
        const img = document.createElement('img');
        img.src = client.dataUri(icon, { size: PREVIEW_SIZE });
        img.alt = '';
        img.decoding = 'async';
        img.loading = 'lazy';
        button.append(img);
        return button;
      })
    );
  };

  const repaintWithColor = async (): Promise<void> => {
    if (!state.icons.length) return;
    const seq = ++state.seq;
    try {
      const icons = await client.icons(
        state.icons.map((icon) => icon.id),
        { color: state.color }
      );
      if (seq === state.seq && icons.length) paint(icons);
    } catch {
      // 只是换色预览失败，保留旧图，不打搅用户
    }
  };

  const runSearch = async (): Promise<void> => {
    const query = state.query.trim();
    const seq = ++state.seq;
    if (!query) {
      paint([]);
      setStatus('输入关键字搜索，比如 home / arrow / user / chart');
      return;
    }
    state.busy = true;
    root.dataset.busy = 'true';
    setStatus(`正在搜索「${query}」…`);
    try {
      const result = await client.search(query, { prefix: state.prefix || undefined, limit: options.limit });
      if (seq !== state.seq) return;
      if (!result.ids.length) {
        paint([]);
        setStatus(`没找到「${query}」的图标：换个词，或把集合换成「全部」`, 'error');
        return;
      }
      const icons = await client.icons(result.ids, { color: state.color });
      if (seq !== state.seq) return;
      paint(icons);
      const more = result.total > result.ids.length ? `，共 ${result.total} 个` : '';
      setStatus(`显示 ${icons.length} 个${more} · 点一下插入`, 'ok');
    } catch (error) {
      if (seq !== state.seq) return;
      paint([]);
      setStatus(`搜索失败：${messageOf(error)}。检查网络或代理后重试`, 'error');
    } finally {
      if (seq === state.seq) {
        state.busy = false;
        delete root.dataset.busy;
      }
    }
  };

  const insert = async (id: string): Promise<void> => {
    if (state.busy) return;
    state.busy = true;
    root.dataset.busy = 'true';
    setStatus(`正在插入 ${id}…`);
    try {
      const nodeId = await options.onInsert(id, { size: state.size, color: state.color });
      setStatus(nodeId ? `已插入 ${id}` : `插入失败：${id}`, nodeId ? 'ok' : 'error');
    } catch (error) {
      setStatus(`插入失败：${messageOf(error)}`, 'error');
    } finally {
      state.busy = false;
      delete root.dataset.busy;
      search.focus();
    }
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  search.addEventListener('input', () => {
    state.query = search.value;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runSearch();
    }, SEARCH_DEBOUNCE);
  });
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    state.query = search.value;
    void runSearch();
  });
  collection.addEventListener('change', () => {
    state.prefix = collection.value;
    if (state.query.trim()) void runSearch();
  });
  sizeSelect.addEventListener('change', () => {
    state.size = Number(sizeSelect.value) || options.defaultSize;
  });
  colorInput.addEventListener('change', () => {
    state.color = colorInput.value;
    void repaintWithColor();
  });
  // 事件委托：网格会被整体替换，逐个绑监听会随图标数量上涨
  grid.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-icon]');
    if (button?.dataset.icon) void insert(button.dataset.icon);
  });

  return {
    element: root,
    focus() {
      search.focus();
      search.select();
    }
  };
}

function template(options: IconPanelOptions): string {
  const collections = options.collections
    .map(
      (tab) =>
        `<option value="${escapeAttr(tab.id)}"${tab.id === '' ? ' selected' : ''}>${escapeHtml(tab.label)}</option>`
    )
    .join('');
  const sizes = options.sizes
    .map(
      (size) =>
        `<option value="${size}"${size === options.defaultSize ? ' selected' : ''}>${size}px</option>`
    )
    .join('');
  return `
    <div class="wp-icons-head">
      <input class="wp-icons-search" type="search" placeholder="搜索图标（如 home、arrow、user）" aria-label="搜索图标" autocomplete="off" spellcheck="false" />
      <select class="wp-icons-set" aria-label="图标集合">${collections}</select>
    </div>
    <div class="wp-icons-opts">
      <label>尺寸<select class="wp-icons-size" aria-label="插入尺寸">${sizes}</select></label>
      <label class="wp-icons-color-wrap">颜色<input class="wp-icons-color" type="color" value="${escapeAttr(options.defaultColor)}" aria-label="图标颜色" /></label>
    </div>
    <p class="wp-icons-status" role="status" aria-live="polite" data-tone="idle">输入关键字搜索，比如 home / arrow / user / chart</p>
    <div class="wp-icons-grid" role="group" aria-label="图标搜索结果"></div>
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