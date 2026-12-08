/**
 * 顶栏视图：工程名、状态文本；动作组由 `actionsHtml()` 挂到舞台栏 `wp-stage-bar`。
 * 撤销 / 重做、工程操作与插件按钮都在 `wp-actions` 里。
 *
 * 依赖的是一个窄端口 `HeaderHost`，不是 `EditorApp`：
 * - 视图不知道工程怎么存、撤销栈怎么维护，只知道「点了要发生什么」；
 * - 因此 `HeaderView` 可以脱离整个编辑器单测（见 `tests/view-header.test.ts`）；
 * - `app.ts` 里只剩 `new HeaderView({...})` 一处组装。
 *
 * DOM 契约（`id` 与原来完全一致，插件与测试都按它找元素）：
 * `#wp-project-name` `#wp-undo` `#wp-redo` `#wp-clear-page` `#wp-clear-confirm`
 * `#wp-clear-cancel` `#wp-clear-ok` `#wp-paste` `#wp-import`
 * `#wp-save-json` `#wp-fingerprint` `#wp-export` `#wp-status` `#wp-header-slot`
 */
import { escapeAttr, escapeHtml } from '../util/escape';
import { ICON } from './icons';

export interface HeaderHost {
  t(path: string, params?: Record<string, string | number>): string;
  projectName(): string;
  /** 改名：写工程 + 落盘 + 把状态栏切回「已保存」 */
  renameProject(name: string): void;
  canUndo(): boolean;
  canRedo(): boolean;
  undo(): void;
  redo(): void;
  canClearPage(): boolean;
  /** 清空当前页面的全部内容（仍保留页面本身）；可撤销 */
  clearPage(): void;
  openPaste(): void;
  /** 打开工程 JSON 的文件选择框（真正的文件输入仍在 app 里） */
  importJson(): void;
  exportJson(): void;
  exportSite(): void;
  fingerprint(): void;
}

/** 内建顶栏动作 id；`editor.setHeaderButtonVisible` 用它隐藏 / 显示固定按钮 */
export const HEADER_ACTION_IDS = [
  'undo',
  'redo',
  'clearPage',
  'paste',
  'import',
  'exportProject',
  'fingerprint',
  'exportSite'
] as const;

export type HeaderActionId = (typeof HEADER_ACTION_IDS)[number];

const HEADER_ACTION_SELECTORS: Record<HeaderActionId, string> = {
  undo: '#wp-undo',
  redo: '#wp-redo',
  clearPage: '#wp-clear-page',
  paste: '#wp-paste',
  import: '#wp-import',
  exportProject: '#wp-save-json',
  fingerprint: '#wp-fingerprint',
  exportSite: '#wp-export'
};

type StatusTone = 'dirty' | 'error';

export class HeaderView {
  private root: HTMLElement | null = null;
  private documentBound = false;
  /** 被 API 隐藏的内建动作：remount 后继续生效 */
  private readonly hiddenActions = new Set<HeaderActionId>();
  private refs: {
    name: HTMLInputElement;
    status: HTMLElement;
    undo: HTMLButtonElement;
    redo: HTMLButtonElement;
    clear: HTMLButtonElement;
    confirm: HTMLElement;
    confirmText: HTMLElement;
    confirmHint: HTMLElement;
    confirmCancel: HTMLButtonElement;
    confirmOk: HTMLButtonElement;
    paste: HTMLButtonElement;
    import: HTMLButtonElement;
    saveJson: HTMLButtonElement;
    fingerprint: HTMLButtonElement;
    export: HTMLButtonElement;
  } | null = null;

  constructor(private readonly host: HeaderHost) {}

  /** 顶栏骨架；`#wp-header-slot` 留给插件按钮（`editor.addHeaderButton`） */
  html(): string {
    const { t } = this.host;
    return `<div class="wp-header">
      <span class="wp-brand"><span class="wp-brand-mark">W</span>Webpager</span>
      <input id="wp-project-name" class="wp-project-name" aria-label="${escapeAttr(t('工程名称'))}" value="${escapeAttr(
        this.host.projectName()
      )}">
      <span id="wp-status" class="wp-status">${escapeHtml(t('header.saved'))}</span>
      <span class="wp-header-spacer"></span>
    </div>`;
  }

  /** 动作组：撤销 / 重做 / 清空、工程操作与插件按钮槽。挂在 `wp-stage-bar` 下。 */
  actionsHtml(): string {
    const { t } = this.host;
    return `<div class="wp-actions" id="wp-header-actions">
        <button id="wp-undo" class="wp-icon-btn" type="button" aria-label="${escapeAttr(t('header.undo'))}" title="${escapeAttr(
          t('header.undo')
        )} ⌘Z">${ICON.undo}</button>
        <button id="wp-redo" class="wp-icon-btn" type="button" aria-label="${escapeAttr(t('header.redo'))}" title="${escapeAttr(
          t('header.redo')
        )} ⇧⌘Z">${ICON.redo}</button>
        <span class="wp-clear-wrap">
          <button id="wp-clear-page" class="wp-icon-btn wp-icon-btn--danger" type="button" aria-label="${escapeAttr(
            t('header.clearPage')
          )}" aria-haspopup="dialog" aria-expanded="false" title="${escapeAttr(t('header.clearPage'))}">${ICON.trash}</button>
          <div id="wp-clear-confirm" class="wp-confirm" role="dialog" aria-labelledby="wp-clear-confirm-text" hidden>
            <p id="wp-clear-confirm-text" class="wp-confirm-text">${escapeHtml(t('header.clearConfirmTitle'))}</p>
            <p class="wp-confirm-hint">${escapeHtml(t('header.clearConfirmHint'))}</p>
            <div class="wp-confirm-actions">
              <button id="wp-clear-cancel" class="wp-confirm-btn" type="button">${escapeHtml(t('header.cancel'))}</button>
              <button id="wp-clear-ok" class="wp-confirm-btn wp-confirm-btn--danger" type="button">${escapeHtml(
                t('header.clearConfirmAction')
              )}</button>
            </div>
          </div>
        </span>
        <button id="wp-paste" class="wp-btn" type="button" title="${escapeHtml(t('header.pasteFragment'))}" aria-label="${escapeHtml(t('header.pasteFragment'))}">${ICON.paste}</button>
        <button id="wp-import" class="wp-btn" type="button" title="${escapeHtml(t('header.importProject'))}" aria-label="${escapeHtml(t('header.importProject'))}">${ICON.upload}</button>
        <button id="wp-save-json" class="wp-btn" type="button" title="${escapeHtml(t('header.exportProject'))}" aria-label="${escapeHtml(t('header.exportProject'))}">${ICON.download}</button>
        <button id="wp-fingerprint" class="wp-btn" type="button" title="${escapeHtml(t('几何指纹'))}" aria-label="${escapeHtml(t('几何指纹'))}">${ICON.target}</button>
        <button id="wp-export" class="wp-btn wp-btn--primary" type="button" title="${escapeHtml(t('header.exportSite'))}" aria-label="${escapeHtml(t('header.exportSite'))}">${ICON.package}</button>
        <span id="wp-header-slot" class="wp-header-slot"></span>
      </div>`;
  }

  /** 骨架插进 DOM 之后调用：查一次元素、绑一次事件，之后不再查 */
  mount(root: HTMLElement): void {
    const q = <T extends Element>(selector: string): T => {
      const el = root.querySelector<T>(selector);
      if (!el) throw new Error(`顶栏缺少元素 ${selector}`);
      return el;
    };
    const refs = {
      name: q<HTMLInputElement>('#wp-project-name'),
      status: q<HTMLElement>('#wp-status'),
      undo: q<HTMLButtonElement>('#wp-undo'),
      redo: q<HTMLButtonElement>('#wp-redo'),
      clear: q<HTMLButtonElement>('#wp-clear-page'),
      confirm: q<HTMLElement>('#wp-clear-confirm'),
      confirmText: q<HTMLElement>('#wp-clear-confirm-text'),
      confirmHint: q<HTMLElement>('#wp-clear-confirm .wp-confirm-hint'),
      confirmCancel: q<HTMLButtonElement>('#wp-clear-cancel'),
      confirmOk: q<HTMLButtonElement>('#wp-clear-ok'),
      paste: q<HTMLButtonElement>('#wp-paste'),
      import: q<HTMLButtonElement>('#wp-import'),
      saveJson: q<HTMLButtonElement>('#wp-save-json'),
      fingerprint: q<HTMLButtonElement>('#wp-fingerprint'),
      export: q<HTMLButtonElement>('#wp-export')
    };
    this.refs = refs;
    this.root = root;
    for (const id of this.hiddenActions) this.applyActionVisible(id, false);

    refs.name.addEventListener('change', () => {
      this.host.renameProject(refs.name.value.trim());
    });
    refs.undo.addEventListener('click', () => this.host.undo());
    refs.redo.addEventListener('click', () => this.host.redo());
    refs.clear.addEventListener('click', () => {
      if (refs.confirm.hidden) this.showClearConfirm();
      else this.hideClearConfirm();
    });
    refs.confirmCancel.addEventListener('click', () => this.hideClearConfirm());
    refs.confirmOk.addEventListener('click', () => {
      this.hideClearConfirm();
      this.host.clearPage();
    });
    if (!this.documentBound) {
      this.documentBound = true;
      // 危险操作确认浮层：点外部或 Esc 都算取消
      document.addEventListener('pointerdown', (event) => {
        if (!this.refs || this.refs.confirm.hidden) return;
        const target = event.target as Node | null;
        if (target && !this.refs.confirm.contains(target) && !this.refs.clear.contains(target)) {
          this.hideClearConfirm();
        }
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && this.refs && !this.refs.confirm.hidden) {
          event.stopPropagation();
          this.hideClearConfirm();
          this.refs.clear.focus();
        }
      });
    }
    refs.paste.addEventListener('click', () => this.host.openPaste());
    refs.import.addEventListener('click', () => this.host.importJson());
    refs.saveJson.addEventListener('click', () => this.host.exportJson());
    refs.fingerprint.addEventListener('click', () => this.host.fingerprint());
    refs.export.addEventListener('click', () => this.host.exportSite());

    this.updateHistory();
  }

  /** 危险操作确认浮层：打开时焦点落在「取消」上，避免误回车直接清空 */
  private showClearConfirm(): void {
    if (!this.refs || this.refs.clear.disabled) return;
    this.refs.confirm.hidden = false;
    this.refs.clear.setAttribute('aria-expanded', 'true');
    this.refs.confirmCancel.focus();
  }

  private hideClearConfirm(): void {
    if (!this.refs || this.refs.confirm.hidden) return;
    this.refs.confirm.hidden = true;
    this.refs.clear.setAttribute('aria-expanded', 'false');
  }

  /** 显示 / 隐藏内建动作；内建按钮 id 契约不变，只切 `hidden` */
  setActionVisible(id: HeaderActionId, visible: boolean): boolean {
    if (visible) this.hiddenActions.delete(id);
    else this.hiddenActions.add(id);
    return this.applyActionVisible(id, visible);
  }

  isActionVisible(id: HeaderActionId): boolean {
    return !this.hiddenActions.has(id);
  }

  private applyActionVisible(id: HeaderActionId, visible: boolean): boolean {
    const button = this.root?.querySelector<HTMLElement>(HEADER_ACTION_SELECTORS[id]);
    if (!button) return false;
    button.hidden = !visible;
    if (id === 'clearPage' && !visible) this.hideClearConfirm();
    return true;
  }

  /** 撤销 / 重做按钮的可用态（每次提交、撤销、重做后调用） */
  updateHistory(): void {
    if (!this.refs) return;
    this.refs.undo.disabled = !this.host.canUndo();
    this.refs.redo.disabled = !this.host.canRedo();
    this.refs.clear.disabled = !this.host.canClearPage();
    if (this.refs.clear.disabled) this.hideClearConfirm();
  }

  setStatus(text: string, tone?: StatusTone): void {
    if (!this.refs) return;
    this.refs.status.textContent = text;
    if (tone) this.refs.status.dataset.tone = tone;
    else delete this.refs.status.dataset.tone;
  }

  /** 切语言：按钮的 title / aria-label 与状态文案重新取一遍，不重建骨架（工程名与状态保持原样） */
  relabel(): void {
    const refs = this.refs;
    if (!refs) return;
    const { t } = this.host;
    // 动作按钮只放图标，文案全在 title / aria-label 上，切语言不能再往按钮里塞文字
    const labeled: Array<[HTMLButtonElement, string]> = [
      [refs.undo, 'header.undo'],
      [refs.redo, 'header.redo'],
      [refs.clear, 'header.clearPage'],
      [refs.paste, 'header.pasteFragment'],
      [refs.import, 'header.importProject'],
      [refs.saveJson, 'header.exportProject'],
      [refs.export, 'header.exportSite'],
      [refs.fingerprint, '几何指纹']
    ];
    for (const [button, key] of labeled) {
      const label = t(key);
      button.setAttribute('aria-label', label);
      if (button.dataset.gateTitle === undefined) button.title = label;
      else {
        // 受限闸门把这颗按钮的提示接管了：只更新底稿，等闸门开关时再刷
        button.dataset.gateTitle = label;
        if (!button.disabled) button.title = label;
      }
    }
    refs.name.setAttribute('aria-label', t('工程名称'));
    refs.confirmText.textContent = t('header.clearConfirmTitle');
    refs.confirmHint.textContent = t('header.clearConfirmHint');
    refs.confirmCancel.textContent = t('header.cancel');
    refs.confirmOk.textContent = t('header.clearConfirmAction');
  }

  /** 重建骨架（`setLocale` 之类整壳重建后调用，重新查一次元素并绑事件） */
  remount(): void {
    if (this.root) this.mount(this.root);
  }

  /** 工程名输入框跟上当前工程（导入 / 切换工程后） */
  syncName(name: string): void {
    if (this.refs && this.refs.name.value !== name) this.refs.name.value = name;
  }
}
