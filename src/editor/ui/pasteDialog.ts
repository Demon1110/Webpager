import type { CreateFragmentResult } from '../fragments/createFromHtml';
import { escapeAttr, escapeHtml } from '../util/escape';

export interface PasteDialogHost {
  t(path: string, params?: Record<string, string | number>): string;
  /** 模态层容器：对话框挂这里，同一时刻只允许一个 */
  portal(): HTMLElement;
  /** 受限模式（Tailwind 运行时未生效）下整个功能不可用 */
  restricted(): boolean;
  toast(message: string): void;
  /** 解析 + 建片段；插件解析管线由宿主注入 */
  create(input: { name: string; group: string; html: string }): CreateFragmentResult;
  /** 建好后：进片段库、可选插入画布、记净化账、持久化、重绘 */
  accept(result: Extract<CreateFragmentResult, { ok: true }>, insert: boolean): void;
}

/** 「粘贴 HTML 建片段」对话框：模板 / 校验回显 / 快捷键都在这里，落库动作交回宿主 */
export function openPasteDialog(host: PasteDialogHost): void {
  if (host.restricted()) {
    host.toast(host.t('受限模式下不可用：Tailwind 运行时未生效'));
    return;
  }
  const portal = host.portal();
  portal.querySelector('.wp-modal-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'wp-modal-overlay';
  overlay.innerHTML = `
      <div class="wp-modal" role="dialog" aria-modal="true" aria-labelledby="wp-paste-title">
        <header class="wp-modal-head">
          <div>
            <h2 id="wp-paste-title">${host.t('粘贴 HTML 建片段')}</h2>
            <p class="wp-modal-hint">${host.t('从 tailblocks.cc 这类站点复制整段 HTML：脚本 / style / iframe 会被剥离，必须是')}<strong>${host.t('单一根元素')}</strong>${host.t('；写 ')}<code>{{param.xxx}}</code>${host.t(' 会变成可编辑参数。')}</p>
          </div>
          <button class="wp-icon-btn" type="button" data-close aria-label="${escapeAttr(host.t('关闭'))}">×</button>
        </header>
        <div class="wp-modal-body">
          <div class="wp-row">
            <label class="wp-field"><span>${host.t('片段名称')}</span>
              <input class="wp-input" id="wp-paste-name" placeholder="${escapeAttr(host.t('例如：定价区'))}" maxlength="24"></label>
            <label class="wp-field"><span>${host.t('分组')}</span>
              <select class="wp-select" id="wp-paste-group">
                <option value="content">content</option>
                <option value="nav">nav</option>
                <option value="media">media</option>
                <option value="custom">custom</option>
              </select></label>
          </div>
          <label class="wp-field"><span>HTML</span>
            <textarea class="wp-textarea wp-paste-area" id="wp-paste-html" placeholder="&lt;section class=&quot;bg-teal-50 px-6 py-20&quot;&gt;…&lt;/section&gt;"></textarea></label>
          <div class="wp-paste-msg" id="wp-paste-msg"></div>
        </div>
        <footer class="wp-modal-actions">
          <button class="wp-btn" type="button" data-close>${host.t('取消')}</button>
          <button class="wp-btn" type="button" id="wp-paste-save">${host.t('仅存入片段库')}</button>
          <button class="wp-btn wp-btn--primary" type="button" id="wp-paste-insert">${host.t('存入并插入画布')}</button>
        </footer>
      </div>`;

  const close = (): void => overlay.remove();
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
  portal.append(overlay);

  const nameInput = overlay.querySelector<HTMLInputElement>('#wp-paste-name')!;
  const groupSelect = overlay.querySelector<HTMLSelectElement>('#wp-paste-group')!;
  const htmlInput = overlay.querySelector<HTMLTextAreaElement>('#wp-paste-html')!;
  const msg = overlay.querySelector<HTMLElement>('#wp-paste-msg')!;
  nameInput.focus();

  const submit = (insert: boolean): void => {
    const result = host.create({
      name: nameInput.value || host.t('未命名片段'),
      group: groupSelect.value,
      html: htmlInput.value
    });
    if (!result.ok) {
      const stats = result.sanitize
        ? `剥离脚本 ${result.sanitize.removedScripts} · 标签 ${result.sanitize.removedTags} · 属性 ${result.sanitize.removedAttrs}`
        : '';
      msg.innerHTML = `<span class="wp-chip wp-chip--error">${escapeHtml(result.code)}</span> ${escapeHtml(result.message)} ${
        stats ? `<span class="wp-paste-stats">${escapeHtml(stats)}</span>` : ''
      }`;
      return;
    }
    host.accept(result, insert);
    close();
  };

  overlay.querySelector('#wp-paste-save')?.addEventListener('click', () => submit(false));
  overlay.querySelector('#wp-paste-insert')?.addEventListener('click', () => submit(true));
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submit(true);
  });
}
