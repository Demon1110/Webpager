/**
 * 通用弹窗（对应 GrapesJS `Modal`）。
 *
 * 编辑器自己的确认框 / 抽屉是专用 UI；这层给插件一个通用模态：
 * `open({ title, content, actions })`，返回内容容器；支持关闭、替换内容、Esc / 背景点击关闭。
 * `content` 传字符串按 HTML 处理（插件自家内容），传 Node 则原样挂载。
 */
export interface ModalAction {
  label: string;
  tone?: 'primary' | 'danger' | 'ghost';
  /** 返回 false 可阻止自动关闭 */
  onClick?: (ctx: ModalContext) => boolean | void;
}

export interface ModalOptions {
  title?: string;
  content?: string | Node;
  actions?: ModalAction[];
  /** 点背景 / Esc 是否关闭，默认 true */
  dismissible?: boolean;
  onClose?: () => void;
}

export interface ModalContext {
  modal: ModalManager;
  close(): void;
  setContent(content: string | Node): void;
  setTitle(title: string): void;
}

export class ModalManager {
  private overlay: HTMLElement | null = null;
  private bodyEl: HTMLElement | null = null;
  private titleEl: HTMLElement | null = null;
  private options: ModalOptions | null = null;
  /**
   * 挂载点：默认 `document.body`。编辑器实例会传自己的 portal，
   * 这样同页多个编辑器各自的弹窗互不干扰，实例销毁时一并清掉。
   */
  private host: HTMLElement | null = null;
  private readonly onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && this.overlay && this.options?.dismissible !== false) this.close();
  };

  /** 指定挂载点；`destroy()` 之后调用无效，避免插件拿到已死的实例继续往页面上塞东西 */
  setHost(host: HTMLElement | null): void {
    this.host = host;
  }

  isOpen(): boolean {
    return this.overlay !== null;
  }

  getContent(): string | Node | null {
    return this.options?.content ?? null;
  }

  /** 打开（已打开时先关旧的） */
  open(options: ModalOptions): HTMLElement {
    this.close();
    this.options = options;
    const overlay = document.createElement('div');
    overlay.className = 'wp-api-modal-overlay';
    overlay.setAttribute('role', 'presentation');

    const panel = document.createElement('div');
    panel.className = 'wp-api-modal';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');

    const head = document.createElement('header');
    head.className = 'wp-api-modal-head';
    const title = document.createElement('h3');
    title.className = 'wp-api-modal-title';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'wp-api-modal-close';
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.close());
    head.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'wp-api-modal-body';
    const foot = document.createElement('footer');
    foot.className = 'wp-api-modal-foot';

    const context: ModalContext = {
      modal: this,
      close: () => this.close(),
      setContent: (content) => this.setContent(content),
      setTitle: (value) => this.setTitle(value)
    };

    for (const action of options.actions ?? []) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `wp-btn wp-btn--sm${action.tone === 'danger' ? ' wp-btn--danger' : ''}${
        action.tone === 'ghost' ? ' wp-btn--ghost' : ''
      }`;
      button.textContent = action.label;
      button.addEventListener('click', () => {
        const result = action.onClick?.(context);
        if (result !== false) this.close();
      });
      foot.append(button);
    }

    if (options.dismissible !== false) {
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) this.close();
      });
      document.addEventListener('keydown', this.onKeydown);
    }

    panel.append(head, body, foot);
    overlay.append(panel);
    (this.host ?? document.body).append(overlay);
    this.overlay = overlay;
    this.bodyEl = body;
    this.titleEl = title;
    this.setTitle(options.title ?? '');
    if (options.content !== undefined) this.setContent(options.content);
    if (!foot.children.length) foot.remove();
    closeBtn.focus();
    return body;
  }

  setTitle(title: string): void {
    if (!this.titleEl) return;
    this.titleEl.textContent = title;
    this.titleEl.hidden = !title;
  }

  setContent(content: string | Node): void {
    if (!this.bodyEl) return;
    this.bodyEl.replaceChildren();
    if (typeof content === 'string') this.bodyEl.innerHTML = content;
    else this.bodyEl.append(content);
    if (this.options) this.options.content = content;
  }

  close(): void {
    if (!this.overlay) return;
    const onClose = this.options?.onClose;
    document.removeEventListener('keydown', this.onKeydown);
    this.overlay.remove();
    this.overlay = null;
    this.bodyEl = null;
    this.titleEl = null;
    this.options = null;
    onClose?.();
  }

  /** 实例销毁时调用：关掉残留弹窗并解绑键盘监听 */
  destroy(): void {
    this.close();
    this.host = null;
  }
}
