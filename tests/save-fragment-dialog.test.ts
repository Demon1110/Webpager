/** 另存为自建片段对话框：默认值、分组、预览截断、落库交接 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  openSaveFragmentDialog,
  type SaveFragmentDialogHost,
  type SaveFragmentDraft
} from '../src/editor/ui/saveFragmentDialog';
import type { CreateTemplateFragmentResult } from '../src/editor/fragments/createFromHtml';

const okResult = {
  ok: true,
  fragment: { id: 'frag1' },
  record: { name: 'section 区块' }
} as unknown as Extract<CreateTemplateFragmentResult, { ok: true }>;

function draft(over: Partial<SaveFragmentDraft> = {}): SaveFragmentDraft {
  return {
    tag: 'section',
    defaultName: 'section 区块',
    defaultGroup: 'content',
    html: '<section></section>',
    elementCount: 3,
    inlinedStyleNodes: 1,
    ...over
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

function makeHost(over: Partial<SaveFragmentDialogHost> = {}) {
  const portal = document.createElement('div');
  document.body.append(portal);
  const log: string[] = [];
  const host: SaveFragmentDialogHost = {
    t: (p, params) => (params ? `${p}|${JSON.stringify(params)}` : p),
    portal: () => portal,
    create: () => okResult,
    accept: (_result, insert, d) => log.push(`accept:${insert}:${d.elementCount}`),
    ...over
  };
  return { host, portal, log };
}

function bind(host: SaveFragmentDialogHost, d: SaveFragmentDraft, portal: HTMLElement) {
  openSaveFragmentDialog(host, d);
  const overlay = portal.querySelector('.wp-modal-overlay') as HTMLElement;
  return {
    overlay,
    name: overlay.querySelector<HTMLInputElement>('#wp-save-frag-name')!,
    group: overlay.querySelector<HTMLSelectElement>('#wp-save-frag-group')!,
    msg: overlay.querySelector<HTMLElement>('#wp-save-frag-msg')!
  };
}

describe('openSaveFragmentDialog', () => {
  it('名称预填并全选，方便直接覆盖', () => {
    const { host, portal } = makeHost();
    const { name } = bind(host, draft({ defaultName: 'nav 区块' }), portal);
    expect(name.value).toBe('nav 区块');
    expect(document.activeElement).toBe(name);
    expect(name.selectionStart).toBe(0);
    expect(name.selectionEnd).toBe('nav 区块'.length);
  });

  it('分组按 draft 预选', () => {
    const { host, portal } = makeHost();
    const { group } = bind(host, draft({ defaultGroup: 'nav' }), portal);
    expect(group.value).toBe('nav');
  });

  it('提示文案带上源标签名', () => {
    const { host, portal } = makeHost();
    const { overlay } = bind(host, draft({ tag: 'footer' }), portal);
    expect(overlay.textContent).toContain('<footer>');
  });

  it('计数与内联样式数如实显示；有内联样式时不加告警色', () => {
    const { host, portal } = makeHost();
    const { overlay } = bind(host, draft({ elementCount: 7, inlinedStyleNodes: 2 }), portal);
    const chips = [...overlay.querySelectorAll('.wp-chip')].map((el) => el.textContent);
    expect(chips.some((text) => text?.includes('7 个元素'))).toBe(true);
    expect(overlay.querySelector('.wp-chip--warn')).toBeNull();
  });

  it('零内联样式时打告警色', () => {
    const { host, portal } = makeHost();
    const { overlay } = bind(host, draft({ inlinedStyleNodes: 0 }), portal);
    expect(overlay.querySelector('.wp-chip--warn')?.textContent).toContain('0 个节点带内联样式');
  });

  it('预览超过 1200 字截断并加省略号', () => {
    const { host, portal } = makeHost();
    const html = `<section>${'x'.repeat(1500)}</section>`;
    const { overlay } = bind(host, draft({ html }), portal);
    const preview = overlay.querySelector('#wp-save-frag-preview')!.textContent ?? '';
    expect(preview.length).toBe(1201);
    expect(preview.endsWith('…')).toBe(true);
  });

  it('短模板原样进预览', () => {
    const { host, portal } = makeHost();
    const { overlay } = bind(host, draft({ html: '<section class="a">t</section>' }), portal);
    expect(overlay.querySelector('#wp-save-frag-preview')!.textContent).toBe('<section class="a">t</section>');
  });

  it('「存入片段库」交 insert=false 并把 draft 带回', () => {
    const { host, portal, log } = makeHost();
    const { overlay } = bind(host, draft({ elementCount: 5 }), portal);
    overlay.querySelector<HTMLElement>('#wp-save-frag-save')!.click();
    expect(log).toEqual(['accept:false:5']);
    expect(portal.querySelector('.wp-modal-overlay')).toBeNull();
  });

  it('「存入并插入画布」交 insert=true', () => {
    const { host, portal, log } = makeHost();
    const { overlay } = bind(host, draft(), portal);
    overlay.querySelector<HTMLElement>('#wp-save-frag-insert')!.click();
    expect(log).toEqual(['accept:true:3']);
  });

  it('名称为空时回落到默认名', () => {
    let seen = '';
    const { host, portal } = makeHost({
      create: (input) => {
        seen = input.name;
        return okResult;
      }
    });
    const { overlay, name } = bind(host, draft({ defaultName: 'section 区块' }), portal);
    name.value = '';
    overlay.querySelector<HTMLElement>('#wp-save-frag-save')!.click();
    expect(seen).toBe('section 区块');
  });

  it('提交时带上用户选的分组与模板 HTML', () => {
    const seen: Array<{ name: string; group: string; templateHtml: string }> = [];
    const { host, portal } = makeHost({
      create: (input) => {
        seen.push(input);
        return okResult;
      }
    });
    const { overlay, name, group } = bind(host, draft({ html: '<section id="s"></section>' }), portal);
    name.value = '新片段';
    group.value = 'media';
    overlay.querySelector<HTMLElement>('#wp-save-frag-save')!.click();
    expect(seen).toEqual([{ name: '新片段', group: 'media', templateHtml: '<section id="s"></section>' }]);
  });

  it('校验失败时回显错误码与文案，且不落库', () => {
    const { host, portal, log } = makeHost({
      create: () => ({ ok: false, code: 'F-MULTIROOT', message: '存在多个根元素' }) as CreateTemplateFragmentResult
    });
    const { overlay, msg } = bind(host, draft(), portal);
    overlay.querySelector<HTMLElement>('#wp-save-frag-save')!.click();
    expect(msg.textContent).toContain('F-MULTIROOT');
    expect(msg.textContent).toContain('存在多个根元素');
    expect(log).toEqual([]);
  });

  it('Ctrl+Enter 走「存入片段库」，Esc 关闭', () => {
    const { host, portal, log } = makeHost();
    const { overlay } = bind(host, draft(), portal);
    overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(log).toEqual(['accept:false:3']);

    const second = bind(host, draft(), portal).overlay;
    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(portal.querySelector('.wp-modal-overlay')).toBeNull();
  });

  it('重复打开会先清掉上一个遮罩', () => {
    const { host, portal } = makeHost();
    bind(host, draft(), portal);
    bind(host, draft(), portal);
    expect(portal.querySelectorAll('.wp-modal-overlay').length).toBe(1);
  });
});
