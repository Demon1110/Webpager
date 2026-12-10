/** 粘贴 HTML 建片段对话框：模板、校验回显、落库交接 */
import { describe, expect, it } from 'vitest';
import { openPasteDialog, type PasteDialogHost } from '../src/editor/ui/pasteDialog';
import type { CreateFragmentResult } from '../src/editor/fragments/createFromHtml';

const okResult = {
  ok: true,
  fragment: { id: 'frag1' },
  record: { name: '定价区' },
  sanitize: { removedScripts: 1, removedTags: 2, removedAttrs: 3, removedStyles: 0, removedComments: 0, convertedButtons: 0, skippedLazy: 0, warnings: [] }
} as unknown as Extract<CreateFragmentResult, { ok: true }>;

function makeHost(over: Partial<PasteDialogHost> = {}) {
  const portal = document.createElement('div');
  document.body.append(portal);
  const log: string[] = [];
  const host: PasteDialogHost = {
    t: (p, params) => (params ? `${p}|${JSON.stringify(params)}` : p),
    portal: () => portal,
    restricted: () => false,
    toast: (m) => log.push(`toast:${m}`),
    create: () => okResult,
    accept: (_result, insert) => log.push(`accept:${insert}`),
    ...over
  };
  return { host, portal, log };
}

function fill(portal: HTMLElement, name: string, html: string): void {
  portal.querySelector<HTMLInputElement>('#wp-paste-name')!.value = name;
  portal.querySelector<HTMLTextAreaElement>('#wp-paste-html')!.value = html;
}

describe('openPasteDialog', () => {
  it('受限模式下只提示，不挂对话框', () => {
    const { host, portal, log } = makeHost({ restricted: () => true });
    openPasteDialog(host);
    expect(portal.querySelector('.wp-modal-overlay')).toBeNull();
    expect(log).toEqual(['toast:受限模式下不可用：Tailwind 运行时未生效']);
  });

  it('打开后挂上遮罩并把焦点给名称输入框', () => {
    const { host, portal } = makeHost();
    openPasteDialog(host);
    expect(portal.querySelector('.wp-modal-overlay')).not.toBeNull();
    expect(document.activeElement?.id).toBe('wp-paste-name');
  });

  it('同一时刻只留一个对话框', () => {
    const { host, portal } = makeHost();
    openPasteDialog(host);
    openPasteDialog(host);
    expect(portal.querySelectorAll('.wp-modal-overlay').length).toBe(1);
  });

  it('「仅存入片段库」把 insert=false 交给宿主', () => {
    const { host, portal, log } = makeHost();
    openPasteDialog(host);
    fill(portal, '定价区', '<section></section>');
    portal.querySelector<HTMLElement>('#wp-paste-save')!.click();
    expect(log).toEqual(['accept:false']);
  });

  it('「存入并插入画布」把 insert=true 交给宿主', () => {
    const { host, portal, log } = makeHost();
    openPasteDialog(host);
    fill(portal, '定价区', '<section></section>');
    portal.querySelector<HTMLElement>('#wp-paste-insert')!.click();
    expect(log).toEqual(['accept:true']);
  });

  it('Ctrl+Enter 等价于「存入并插入画布」', () => {
    const { host, portal, log } = makeHost();
    openPasteDialog(host);
    fill(portal, '定价区', '<section></section>');
    portal
      .querySelector('.wp-modal-overlay')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(log).toEqual(['accept:true']);
  });

  it('成功后关闭对话框', () => {
    const { host, portal } = makeHost();
    openPasteDialog(host);
    fill(portal, '定价区', '<section></section>');
    portal.querySelector<HTMLElement>('#wp-paste-save')!.click();
    expect(portal.querySelector('.wp-modal-overlay')).toBeNull();
  });

  it('校验失败时回显错误码与净化统计，且不落库', () => {
    const { host, portal, log } = makeHost({
      create: () =>
        ({
          ok: false,
          code: 'F-MULTIROOT',
          message: '必须只有一个根元素',
          sanitize: { removedScripts: 2, removedTags: 1, removedAttrs: 0 }
        }) as unknown as CreateFragmentResult
    });
    openPasteDialog(host);
    fill(portal, '定价区', '<section></section><section></section>');
    portal.querySelector<HTMLElement>('#wp-paste-save')!.click();
    const msg = portal.querySelector<HTMLElement>('#wp-paste-msg')!.textContent ?? '';
    expect(msg).toContain('F-MULTIROOT');
    expect(msg).toContain('必须只有一个根元素');
    expect(msg).toContain('剥离脚本 2');
    expect(log).toEqual([]);
    expect(portal.querySelector('.wp-modal-overlay')).not.toBeNull();
  });

  it('名称为空时交默认名，不把空串传给宿主', () => {
    let seen = '';
    const { host, portal } = makeHost({
      create: (input) => {
        seen = input.name;
        return okResult;
      }
    });
    openPasteDialog(host);
    fill(portal, '', '<section></section>');
    portal.querySelector<HTMLElement>('#wp-paste-save')!.click();
    expect(seen).toBe('未命名片段');
  });

  it('Esc 与取消按钮都能关掉', () => {
    const { host, portal } = makeHost();
    openPasteDialog(host);
    portal
      .querySelector('.wp-modal-overlay')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(portal.querySelector('.wp-modal-overlay')).toBeNull();

    openPasteDialog(host);
    (portal.querySelector('[data-close]') as HTMLElement).click();
    expect(portal.querySelector('.wp-modal-overlay')).toBeNull();
  });
});
