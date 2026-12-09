/**
 * 画布视图：把页面节点树投影到 `#wp-canvas`，并维护画布壳上的三件事——
 * 明暗预览类、断点档位标记、选中态与"滚到可视区"。
 *
 * 依赖窄端口 `CanvasHost`：HTML 与统计数字由宿主算好（谁懂 `renderNode`、
 * 谁懂 Tailwind 运行时，谁去算），视图只负责落 DOM。
 *
 * DOM 契约：`#wp-canvas` `#wp-canvas-frame` `#wp-canvas-meta` `#wp-class-meta`，
 * 以及注入到 `<head>` 的 `#wp-overrides` `#wp-page-styles` 两个 `<style>`。
 */
import type { ThemeScheme } from '../model/theme';
import { cssEscape } from '../util/escape';
import { patchCanvas, type CanvasPatchResult } from './canvasPatch';

export interface CanvasStats {
  nodes: number;
  /** 画布内出现的类名总数 */
  classTotal: number;
  /** 其中已生成规则的数量 */
  classActive: number;
  /** 没有生成规则的类名（拼写错误 / 运行时未支持） */
  unresolved: string[];
}

/** 当前画布档位：宽度 0 = 自适应，高度 0 = 跟随内容 */
export interface CanvasFrame {
  id: string;
  width: number;
  height: number;
  /** 非空才落 `data-wp-bp`（媒体条件档），否则算自适应档 */
  media: string;
}

/** 一次重绘需要的全部素材：宿主算好一次，视图用一次，避免多次往返 */
export interface CanvasPayload {
  /** 已渲染好的页面 HTML */
  html: string;
  /** 需要交给 Tailwind 运行时解析的类名（受限模式下为空） */
  classNames: string[];
  /** 覆盖类（意图 + CSS 属性面板）文本，与导出 `css/site.css` 同一份 */
  overrideCss: string;
  /** 本页样式集里的通用选择器规则，与导出 `css/pages/<page>.css` 同一份 */
  pageCss: string;
  stats: CanvasStats;
}

export interface CanvasHost {
  t(path: string, params?: Record<string, string | number>): string;
  /** 编辑器根元素（视图的查询作用域） */
  root(): HTMLElement;
  payload(): CanvasPayload;
  /** 页面为空时的占位文案 */
  emptyHint(): string;
  applyRuntimeClasses(names: string[]): void;
  selectedId(): string | null;
  /** 上次已经滚到可视区的节点（同一次选中不重复滚动） */
  revealedId(): string | null;
  markRevealed(id: string): void;
  scheme(): ThemeScheme;
  previewDark(): boolean;
  frame(): CanvasFrame | null;
  /** 画布画完：顶栏撤销态、页面页签、悬浮工具条等跟着刷新 */
  afterRender(): void;
}

export class CanvasView {
  /** 上一次真正写进画布的 HTML：结构没变就不重写 DOM，只补选中态 */
  private lastHtml: string | null = null;
  /** 上一次增量更新的统计（调试 / e2e 断言用：能确认没走整块重建） */
  private lastPatch: CanvasPatchResult | null = null;

  constructor(private readonly host: CanvasHost) {}

  /** 最近一次更新的方式与命中数；首屏之前为 `null` */
  getLastPatch(): CanvasPatchResult | null {
    return this.lastPatch;
  }

  /** 整块画布重绘：配色 → 档位 → HTML → 样式注入 → 选中态 → 统计 */
  render(): void {
    this.applyScheme();
    this.applyBreakpoint();

    const payload = this.host.payload();
    const canvas = this.canvas();
    const html = payload.html || this.host.emptyHint();

    // 选中态、统计这类变化不改结构：重写 innerHTML 会把滚动位置、正在编辑的
    // contenteditable 和动画状态一起清掉，闪一下还掉帧。结构相同就只换样式与选中。
    if (html !== this.lastHtml) {
      if (this.lastHtml === null) {
        // 首屏：直接写，不用比
        canvas.innerHTML = html;
      } else {
        // 后续更新：按 data-wp-id 对齐做增量，只写真正变了的节点
        this.lastPatch = patchCanvas(canvas, html);
      }
      this.lastHtml = html;
    } else {
      for (const el of Array.from(canvas.querySelectorAll('.wp-selected'))) el.classList.remove('wp-selected');
    }

    this.host.applyRuntimeClasses(payload.classNames);
    this.injectStyle('wp-overrides', payload.overrideCss);
    this.injectStyle('wp-page-styles', payload.pageCss);

    this.restoreSelection(canvas);
    this.paintStats(payload.stats);
    this.host.afterRender();
  }

  /** 明暗预览：`.dark` / `.light` 挂在画布上，与导出站点同一套 class 策略 */
  applyScheme(): void {
    const canvas = this.canvas();
    const scheme = this.host.scheme();
    const systemDark =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
        : false;
    const dark =
      scheme === 'dark' ? true : scheme === 'light' ? false : scheme === 'switch' ? this.host.previewDark() : systemDark;
    canvas.classList.toggle('dark', dark);
    canvas.classList.toggle('light', !dark);
    canvas.dataset.wpScheme = dark ? 'dark' : 'light';
  }

  /** 档位标记：只有带媒体条件的设备才落 `data-wp-bp` */
  applyBreakpoint(): void {
    const canvas = this.canvas();
    const frame = this.host.frame();
    if (frame && frame.media.trim() !== '') canvas.dataset.wpBp = frame.id;
    else delete canvas.dataset.wpBp;
    this.applyFrameSize();
  }

  /** 档位宽高落到画布框上（0 = 自适应 / 跟随内容） */
  applyFrameSize(): void {
    const box = this.host.root().querySelector<HTMLElement>('#wp-canvas-frame');
    if (!box) return;
    const frame = this.host.frame();
    box.style.maxWidth = frame && frame.width > 0 ? `${frame.width}px` : '100%';
    box.style.minHeight = frame && frame.height ? `${frame.height}px` : '';
  }

  private restoreSelection(canvas: HTMLElement): void {
    const id = this.host.selectedId();
    if (!id) return;
    const el = canvas.querySelector<HTMLElement>(`[data-wp-id="${cssEscape(id)}"]`);
    if (!el) return;
    el.classList.add('wp-selected');
    // 选中变化时把节点带进可视区：只滚画布这一栏，不动窗口与其它栏
    if (this.host.revealedId() === id) return;
    const scroller = el.closest<HTMLElement>('.wp-stage-scroll');
    if (scroller) {
      const box = el.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      if (box.top < view.top + 8 || box.bottom > view.bottom - 8) {
        scroller.scrollTop += box.top - view.top - 24;
      }
    }
    this.host.markRevealed(id);
  }

  private paintStats(stats: CanvasStats): void {
    const root = this.host.root();
    const nodeMeta = root.querySelector<HTMLElement>('#wp-canvas-meta');
    if (nodeMeta) nodeMeta.textContent = this.host.t('节点数', { count: stats.nodes });
    const classMeta = root.querySelector<HTMLElement>('#wp-class-meta');
    if (!classMeta) return;
    classMeta.textContent = this.host.t('类名生效数', { count: stats.classTotal, active: stats.classActive });
    classMeta.title = stats.unresolved.length
      ? `以下类名没有生成规则（拼写不对或运行时未支持）：\n${stats.unresolved.slice(0, 30).join('\n')}${
          stats.unresolved.length > 30 ? `\n… 共 ${stats.unresolved.length} 个` : ''
        }`
      : '画布内所有类名都已生成规则';
  }

  /** 两个样式标签按需创建、内容不变就不写（避免整页样式重算） */
  private injectStyle(id: string, css: string): void {
    let style = document.getElementById(id) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = id;
      document.head.appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
  }

  private canvas(): HTMLElement {
    const el = this.host.root().querySelector<HTMLElement>('#wp-canvas');
    if (!el) throw new Error('画布缺少元素 #wp-canvas');
    return el;
  }
}