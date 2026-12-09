/**
 * Custom Element 适配器（外部入口 `@demon1110/webpager/element`）。
 *
 * 给「不是 React/Vue，也不想写任何 JS 框架代码」的宿主用：注册一次标签，
 * 之后在 HTML 里写 `<wp-editor mode="readonly" height="640">` 就行。
 *
 * 属性（attribute）是字符串，所以只支持能从字符串表达的选项：
 *   - `mode`：edit / readonly / preview
 *   - `height`：数字（px）或任意 CSS 长度
 *   - `locale`：如 zh-CN
 *   - `src`：工程 JSON 的 URL（异步 fetch）
 * 复杂选项（plugins、messages）走属性 `options`（JS 赋值）。
 *
 * 事件（全部 `bubbles: true, composed: true`，可以从 shadow DOM 里冒出来）：
 *   `wp-ready` `wp-mode-change` `wp-change` `wp-error`
 */
import type { EditorMode } from '../../editor/core/mode';
import type { EditorInstance } from '../createEditor';
import { createEditorController, type EditorControllerOptions } from './controller';

export const WP_EDITOR_TAG = 'wp-editor';

type Mode = Exclude<EditorMode, 'destroyed'>;

function normalizeMode(value: string | null): Mode | null {
  if (value === 'edit' || value === 'readonly' || value === 'preview') return value;
  return null;
}

function heightToCss(value: string | null): string | null {
  if (!value) return null;
  return /^\d+$/.test(value.trim()) ? `${value.trim()}px` : value;
}

/**
 * 元素类本身。`defineWebpagerElement()` 把它注册到 `<wp-editor>`；
 * 想换标签名（例如宿主已有同名元素）可以自己 `customElements.define('my-editor', WebpagerElement)`。
 */
class WebpagerElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['mode', 'height', 'locale', 'src'];
  }

  /** JS 侧完整选项；赋值时若已挂载会重建实例 */
  options: Omit<EditorControllerOptions, 'mode'> = {};

  private controller: ReturnType<typeof createEditorController> | null = null;
  private offMode: (() => void) | null = null;
  private loaded = false;

  connectedCallback(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.mount();
  }

  disconnectedCallback(): void {
    this.loaded = false;
    this.offMode?.();
    this.offMode = null;
    this.controller?.detach();
    this.controller = null;
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (!this.loaded) return;
    if (name === 'mode') {
      const mode = normalizeMode(value);
      if (mode) this.controller?.setMode(mode);
      return;
    }
    // height / locale / src 变了就重建：这几个只在构造时生效
    if (name === 'height') this.style.height = heightToCss(value) ?? '';
    if (name === 'src' || name === 'locale') this.remount();
  }

  get instance(): EditorInstance | null {
    return this.controller?.instance ?? null;
  }

  get mode(): EditorMode {
    return this.controller?.mode ?? normalizeMode(this.getAttribute('mode')) ?? 'edit';
  }

  private remount(): void {
    this.offMode?.();
    this.controller?.detach();
    this.controller = null;
    this.mount();
  }

  private mount(): void {
    const mode = normalizeMode(this.getAttribute('mode')) ?? 'edit';
    const height = heightToCss(this.getAttribute('height'));
    if (height) this.style.height = height;

    const controller = createEditorController({
      ...this.options,
      ...(this.getAttribute('locale') ? { locale: this.getAttribute('locale') as string } : {}),
      mode
    });
    this.controller = controller;

    const start = async (): Promise<void> => {
      const src = this.getAttribute('src');
      if (src) {
        try {
          const response = await fetch(src);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          this.options = { ...this.options, project: (await response.json()) as EditorControllerOptions['project'] };
        } catch (error) {
          this.dispatch('wp-error', { error });
          return;
        }
      }
      if (!this.isConnected) return;
      const instance = controller.attach(this);
      this.offMode = instance.mode.onChange(({ to }) => this.dispatch('wp-mode-change', { mode: to }));
      instance.on('editor:change', (change) => this.dispatch('wp-change', change));
      void instance.ready.then(() => this.dispatch('wp-ready', { instance }));
    };
    void start();
  }

  private dispatch(type: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
}

/** 幂等注册：重复调用不会抛「already defined」 */
export function defineWebpagerElement(): void {
  if (typeof window === 'undefined' || !window.customElements) return;
  if (window.customElements.get(WP_EDITOR_TAG)) return;
  window.customElements.define(WP_EDITOR_TAG, WebpagerElement);
}

export { WebpagerElement };
