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

/**
 * 全局弹窗栈：同页可以挂多个编辑器，各自都能开弹窗。
 * `Esc` 只该关「最上面那一个」——之前每个实例都往 `document` 上挂 keydown，
 * 两个弹窗同时开着时按一次 Esc 会一起关掉。
 */
const modalStack: ModalManager[] = [];

export class ModalManager {
  private overlay: HTMLElement | null = null;
  private panelEl: HTMLElement | null = null;
  private bodyEl: HTMLElement | null = null;
  private titleEl: HTMLElement | null = null;
  private options: ModalOptions | null = null;
  /** 打开前的焦点，关闭时还回去（键盘用户不该被丢在页面顶部） */
  private previousFocus: HTMLElement | null = null;
  /**
   * 打开期间被本弹窗置 `inert` 的背景元素。
   *
   * 焦点陷阱只拦得住 Tab，拦不住读屏的「虚拟光标」——它会把弹窗背后整页念一遍。
   * 所以打开时把祖先链上的兄弟节点逐个 `inert`（浏览器会同时屏蔽焦点、指针与可访问树），
   * 关闭时精确还原「自己设过的那几个」，避免把别人（另一个弹窗、宿主自己）设的 inert 抹掉。
   */
  private inerted: Element[] = [];
  /**
   * 挂载点：默认 `document.body`。编辑器实例会传自己的 portal，
   * 这样同页多个编辑器各自的弹窗互不干扰，实例销毁时一并清掉。
   */
  private host: HTMLElement | null = null;
  private readonly onKeydown = (event: KeyboardEvent) => {
    if (!this.overlay) return;
    // 只有栈顶弹窗响应键盘
    if (modalStack[modalStack.length - 1] !== this) return;
    if (event.key === 'Escape') {
      if (this.options?.dismissible === false) return;
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'Tab') this.trapFocus(event);
  };

  /** 指定挂载点；`destroy()` 之后调用无效，避免插件拿到已死的实例继续往页面上塞东西 */
  setHost(host: HTMLElement | null): void {
    this.host = host;
  }

  isOpen(): boolean {
    return this.overlay !== null;
  }

  /** 把 Tab 焦点限制在弹窗内（最简实现：首尾回环） */
  private trapFocus(event: KeyboardEvent): void {
    const panel = this.panelEl;
    if (!panel) return;
    // 可见性判断只用 `hidden` 属性：`offsetParent` 在没有布局的环境（jsdom、display:contents 宿主）
    // 恒为 null，会把所有候选都过滤掉
    const focusable = [
      ...panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ].filter((el) => !el.hidden);
    if (focusable.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && (active === first || !panel.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /**
   * 从弹窗往上逐层把「不在自己这条链上」的兄弟节点标 `inert`。
   *
   * 为什么要往上走而不是只处理一层：弹窗挂在编辑器的 portal 里（`host` 是 `.wp-app` 的子节点），
   * 只处理 portal 的兄弟不够——`.wp-app` 在宿主页面上还有兄弟，读屏照样能念到。
   * 已经是 `inert` 的不进 `inerted`：那是别人（外层弹窗 / 宿主）设的，不该由我们解开。
   */
  private applyInert(overlay: HTMLElement): void {
    let node: Element | null = overlay;
    while (node && node !== document.body && node.parentElement) {
      const parent: HTMLElement = node.parentElement;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === node || sibling.hasAttribute('inert')) continue;
        sibling.setAttribute('inert', '');
        this.inerted.push(sibling);
      }
      node = parent;
    }
  }

  /** 只解自己设过的那几个；顺序无关，但去重后逐个 `removeAttribute` 更省事 */
  private restoreInert(): void {
    for (const element of this.inerted) element.removeAttribute('inert');
    this.inerted = [];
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
    }
    // 键盘监听总是挂（`dismissible: false` 时也要拦 Tab 做焦点陷阱），
    // 但只有栈顶实例会真的响应
    document.addEventListener('keydown', this.onKeydown);

    panel.tabIndex = -1;
    panel.append(head, body, foot);
    overlay.append(panel);
    (this.host ?? document.body).append(overlay);
    modalStack.push(this);
    this.applyInert(overlay);
    this.overlay = overlay;
    this.panelEl = panel;
    this.bodyEl = body;
    this.titleEl = title;
    this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.setTitle(options.title ?? '');
    if (options.content !== undefined) this.setContent(options.content);
    if (!foot.children.length) foot.remove();
    // 有标题时用标题做无障碍名称，否则退化为「弹窗」
    panel.setAttribute('aria-label', options.title ?? '弹窗');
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
    const index = modalStack.indexOf(this);
    if (index >= 0) modalStack.splice(index, 1);
    this.overlay.remove();
    this.restoreInert();
    this.overlay = null;
    this.panelEl = null;
    this.bodyEl = null;
    this.titleEl = null;
    this.options = null;
    const restore = this.previousFocus;
    this.previousFocus = null;
    // 还焦点：只有元素还在文档里才恢复（可能已被重绘替换）
    if (restore?.isConnected) restore.focus();
    onClose?.();
  }

  /** 实例销毁时调用：关掉残留弹窗并解绑键盘监听 */
  destroy(): void {
    this.close();
    this.host = null;
  }
}
