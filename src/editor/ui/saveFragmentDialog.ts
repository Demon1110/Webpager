import type { CreateTemplateFragmentResult } from '../fragments/createFromHtml';
import { escapeAttr, escapeHtml } from '../util/escape';

/** 对话框需要的、从节点算出来的只读快照 */
export interface SaveFragmentDraft {
  /** 源节点的标签名，用于提示文案（文本节点按 p 计） */
  tag: string;
  /** 默认片段名（已截到 24 字） */
  defaultName: string;
  /** 默认分组：nav / header / footer 归到 nav，其余 content */
  defaultGroup: string;
  /** 由节点树生成的模板 HTML（可能很长，模板自行截断预览） */
  html: string;
  elementCount: number;
  inlinedStyleNodes: number;
}

export interface SaveFragmentDialogHost {
  t(path: string, params?: Record<string, string | number>): string;
  portal(): HTMLElement;
  create(input: { name: string; group: string; templateHtml: string }): CreateTemplateFragmentResult;
  /** 建好后：进片段库、可选插入画布、提示、重绘 */
  accept(result: Extract<CreateTemplateFragmentResult, { ok: true }>, insert: boolean, draft: SaveFragmentDraft): void;
}

/**
 * 「另存为自建片段」对话框：只负责表单与校验回显。
 * 模板由调用方从节点树提前算好（`templateHtmlFromNode`），这里不碰模型。
 */
export function openSaveFragmentDialog(host: SaveFragmentDialogHost, draft: SaveFragmentDraft): void {
  const { t } = host;
  const preview = draft.html.length > 1200 ? `${draft.html.slice(0, 1200)}…` : draft.html;
  const portal = host.portal();
  portal.querySelector('.wp-modal-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'wp-modal-overlay';
  overlay.innerHTML = `
      <div class="wp-modal wp-modal--wide" role="dialog" aria-modal="true" aria-labelledby="wp-save-frag-title">
        <header class="wp-modal-head">
          <div>
            <h2 id="wp-save-frag-title">${t('另存为自建片段')}</h2>
            <p class="wp-modal-hint">${t('把当前 ')}&lt;${escapeHtml(draft.tag)}&gt;${t(' 连同整棵子树收进片段库。覆盖类里的样式会写成 ')}<code>style</code>${t(' 内联保留，')}<code>data-wp-nav</code>${t(' 保留成占位（导航仍跟站点导航走）；存下来的是快照，之后与原节点不再联动。')}</p>
          </div>
          <button class="wp-icon-btn" type="button" data-close aria-label="${escapeAttr(t('关闭'))}">×</button>
        </header>
        <div class="wp-modal-body">
          <div class="wp-row">
            <label class="wp-field"><span>${t('片段名称')}</span>
              <input class="wp-input" id="wp-save-frag-name" maxlength="24" value="${escapeAttr(draft.defaultName)}"></label>
            <label class="wp-field"><span>${t('分组')}</span>
              <select class="wp-select" id="wp-save-frag-group">
                ${['content', 'nav', 'media', 'custom']
                  .map((value) => `<option value="${value}" ${value === draft.defaultGroup ? 'selected' : ''}>${value}</option>`)
                  .join('')}
              </select></label>
          </div>
          <div class="wp-row">
            <span class="wp-chip">${draft.elementCount} 个元素</span>
            <span class="wp-chip ${draft.inlinedStyleNodes > 0 ? '' : 'wp-chip--warn'}">${draft.inlinedStyleNodes} 个节点带内联样式</span>
          </div>
          <label class="wp-field"><span>${t('模板预览')}</span>
            <pre class="wp-frag-preview" id="wp-save-frag-preview">${escapeHtml(preview)}</pre></label>
          <div class="wp-paste-msg" id="wp-save-frag-msg"></div>
        </div>
        <footer class="wp-modal-actions">
          <button class="wp-btn" type="button" data-close>${t('取消')}</button>
          <button class="wp-btn" type="button" id="wp-save-frag-insert">${t('存入并插入画布')}</button>
          <button class="wp-btn wp-btn--primary" type="button" id="wp-save-frag-save">${t('存入片段库')}</button>
        </footer>
      </div>`;

  const close = (): void => overlay.remove();
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
  portal.append(overlay);

  const nameInput = overlay.querySelector<HTMLInputElement>('#wp-save-frag-name')!;
  const groupSelect = overlay.querySelector<HTMLSelectElement>('#wp-save-frag-group')!;
  const msg = overlay.querySelector<HTMLElement>('#wp-save-frag-msg')!;
  nameInput.focus();
  nameInput.select();

  const submit = (insert: boolean): void => {
    const result = host.create({
      name: nameInput.value || draft.defaultName,
      group: groupSelect.value,
      templateHtml: draft.html
    });
    if (!result.ok) {
      msg.innerHTML = `<span class="wp-chip wp-chip--error">${escapeHtml(result.code)}</span> ${escapeHtml(result.message)}`;
      return;
    }
    host.accept(result, insert, draft);
    close();
  };

  overlay.querySelector('#wp-save-frag-save')?.addEventListener('click', () => submit(false));
  overlay.querySelector('#wp-save-frag-insert')?.addEventListener('click', () => submit(true));
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submit(false);
  });
}
