/**
 * 检查器「类名」段：token 面板 + 增删绑定。
 *
 * 视图只管排版与事件，写节点由宿主 `applyClasses(nodeId, tokens)` 决定（走 `updateNode`，可撤销）。
 * token 的识别口径（运行时能不能生成规则）留在这里，因为它是这一段自己的展示逻辑。
 */
import type { ElementNode } from '../../model/types';
import { classifyToken, mergeClassTokens, removeClassToken } from '../../style/classTokens';
import { groupKey, parseUtilityClass } from '../../tailwind/parseUtilityClass';
import { ruleForClass } from '../../tailwind/runtime';
import { suggestClasses, type ClassSuggestion } from '../../tailwind/suggest';
import { escapeAttr, escapeHtml } from '../../util/escape';
import type { Translate } from '../inspector';

/** 候选条数：10 条恰好一屏，再多就得滚，反而慢 */
const SUGGEST_LIMIT = 10;

export interface ClassesHost {
  t: Translate;
  node: ElementNode;
  /** 受限模式下新增类名不会生成 utility，输入框与按钮直接禁用 */
  restricted: boolean;
  isPageRoot: boolean;
  applyClasses(nodeId: string, tokens: string[]): void;
  toast(message: string): void;
}

export function classesHtml(host: ClassesHost): string {
  const { t, node } = host;
  const tokens = node.classList.map((token) => ({
    token,
    kind: classifyToken(token, (item) => ruleForClass(item, 'export') !== null)
  }));
  const chipHtml = tokens.length
    ? tokens
        .map(
          ({ token, kind }) => `<span class="wp-token" data-token="${escapeAttr(token)}" data-kind="${kind}"${
            kind === 'unknown' ? ` title="${escapeAttr(t('运行时未识别：不会生成任何样式'))}"` : ''
          }><code>${escapeHtml(token)}</code><button class="wp-token-x" type="button" data-token-remove="${escapeAttr(
            token
          )}" aria-label="${escapeAttr(t('移除类名'))} ${escapeAttr(token)}">✕</button></span>`
        )
        .join('')
    : `<span class="wp-empty-hint">${t('还没有类名，这个节点只用标签默认样式。')}</span>`;
  const unknown = tokens.filter((item) => item.kind === 'unknown').length;
  // 页面根容器的类名由导出固定（wp-page），改它没有意义，直接不给入口
  if (host.isPageRoot) {
    return `<details class="wp-section"><summary>${t('section.classes')}<span class="wp-chip">${t('类名数', { count: tokens.length })}</span></summary>
      <div class="wp-section-body"><span class="wp-empty-hint">${t('页面根容器的类名固定为 ')}<code>wp-page</code>${t('，选中内部节点再编辑类名。')}</span></div>
    </details>`;
  }
  return `<details class="wp-section" open><summary>${t('section.classes')}<span class="wp-chip">${t('类名数', {
    count: tokens.length
  })}${unknown ? ` · ${unknown} 未识别` : ''}</span></summary>
    <div class="wp-section-body wp-class-panel">
      <div class="wp-token-list">${chipHtml}</div>
      <div class="wp-attr-add">
        <span class="wp-class-input-wrap">
          <input class="wp-input" id="wp-class-input" ${host.restricted ? 'disabled' : ''} placeholder="md:p-6  hover:bg-teal-600  w-[calc(100%-2rem)]" aria-label="${escapeAttr(
            t('新增类名')
          )}" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="wp-class-suggest" autocomplete="off">
          <div class="wp-suggest" id="wp-class-suggest" role="listbox" aria-label="${escapeAttr(t('类名候选'))}" hidden></div>
        </span>
        <button class="wp-btn" type="button" id="wp-class-add" ${host.restricted ? 'disabled' : ''}>${t('添加')}</button>
      </div>
      ${
        host.restricted
          ? `<span class="wp-empty-hint wp-conflict">${t('受限模式：新增类名不会生成 utility，已在输入框禁用；样式请用「CSS 属性」面板落覆盖类。')}</span>`
          : `<span class="wp-empty-hint">${t('一个输入可放多个（空格 / 逗号分隔）。变体照 Tailwind 写法：')}<code>hover:</code>${t(
              ' 悬停、'
            )}<code>md:</code> ≥640、<code>dark:</code>${t(' 深色；')}<code>wp-t-*</code>${t(
              ' 是站点主题语义色。黄标 = 未识别，不会生效。'
            )}</span>`
      }
    </div>
  </details>`;
}

export function bindClasses(root: ParentNode, host: ClassesHost): void {
  const { t, node } = host;
  const input = root.querySelector<HTMLInputElement>('#wp-class-input');
  const list = root.querySelector<HTMLElement>('#wp-class-suggest');

  /* ------------------------------------------------------ 类名补全（前缀） */
  let items: ClassSuggestion[] = [];
  let active = -1;

  const closeList = (): void => {
    items = [];
    active = -1;
    if (list) {
      list.hidden = true;
      list.innerHTML = '';
    }
    input?.setAttribute('aria-expanded', 'false');
    input?.removeAttribute('aria-activedescendant');
  };

  const paint = (): void => {
    if (list) {
      list.innerHTML = items
        .map(
          (item, index) =>
            `<div class="wp-suggest-item${index === active ? ' is-active' : ''}" id="wp-class-suggest-${index}" role="option" aria-selected="${
              index === active
            }" data-index="${index}"><code>${escapeHtml(item.value)}</code><span>${escapeHtml(t(item.hint))}</span></div>`
        )
        .join('');
      list.hidden = items.length === 0;
    }
    input?.setAttribute('aria-expanded', items.length ? 'true' : 'false');
    if (items.length && active >= 0) input?.setAttribute('aria-activedescendant', `wp-class-suggest-${active}`);
    else input?.removeAttribute('aria-activedescendant');
  };

  /** 光标所在的 token：输入框允许一次写多个，只补全正在敲的那个 */
  const tokenAtCaret = (): { value: string; start: number; end: number } | null => {
    if (!input) return null;
    const caret = input.selectionStart ?? input.value.length;
    const match = /[^\s,;]*$/.exec(input.value.slice(0, caret));
    const value = match ? match[0] : '';
    return { value, start: caret - value.length, end: caret };
  };

  const refresh = (): void => {
    const token = tokenAtCaret();
    if (host.restricted || !token) {
      closeList();
      return;
    }
    items = suggestClasses(token.value, SUGGEST_LIMIT, node.classList);
    // 不默认选中：Enter 仍保留「直接加入」的含义，方向键/Tab 才落到候选上
    active = -1;
    paint();
  };

  const complete = (value: string): void => {
    const token = tokenAtCaret();
    if (!input || !token) return;
    input.value = `${input.value.slice(0, token.start)}${value} ${input.value.slice(token.end)}`;
    const caret = token.start + value.length + 1;
    input.focus();
    input.setSelectionRange(caret, caret);
    closeList();
    refresh();
  };

  const add = () => {
    if (!input) return;
    const merged = mergeClassTokens(node.classList, input.value);
    if (merged.rejected.length > 0) host.toast(`${merged.rejected[0].token}：${merged.rejected[0].reason}`);
    if (merged.added.length === 0) {
      if (merged.rejected.length === 0 && input.value.trim()) host.toast('这些类名已经有了');
      return;
    }
    // 同组冲突（md:p-6 与 md:p-8、hover:bg-a 与 hover:bg-b）以后加的为准，并告知替换
    const kept: string[] = [];
    const replaced: string[] = [];
    for (const token of merged.tokens) {
      const util = parseUtilityClass(token);
      const key = util ? groupKey(util) : null;
      if (key) {
        const index = kept.findIndex((item) => {
          const other = parseUtilityClass(item);
          return Boolean(other) && groupKey(other!) === key;
        });
        if (index >= 0) {
          const old = kept.splice(index, 1)[0];
          if (merged.added.includes(token)) replaced.push(`${old} → ${token}`);
        }
      }
      kept.push(token);
    }
    host.applyClasses(node.id, kept);
    if (replaced.length > 0) host.toast(t('同组已替换：{names}', { names: replaced.join('、') }));
  };

  input?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeList();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!items.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = active < 0 ? (step > 0 ? 0 : items.length - 1) : (active + step + items.length) % items.length;
      paint();
      return;
    }
    if (event.key === 'Tab' && items.length) {
      // Tab 是「收下当前这条」：没选中就收第一条，省得先按方向键
      event.preventDefault();
      complete(items[active >= 0 ? active : 0].value);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      // 列表开着且选中了某条 = 补全；否则还是原来的「加入类名」
      if (items.length && active >= 0) complete(items[active].value);
      else add();
    }
  });
  input?.addEventListener('input', refresh);
  input?.addEventListener('click', refresh);
  input?.addEventListener('blur', () => window.setTimeout(closeList, 120));
  list?.addEventListener('mousedown', (event) => {
    // 按下就阻止失焦，否则 blur 先跑、点击落空
    if ((event.target as HTMLElement).closest('.wp-suggest-item')) event.preventDefault();
  });
  list?.addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.wp-suggest-item');
    if (!item) return;
    const suggestion = items[Number(item.dataset.index)];
    if (suggestion) complete(suggestion.value);
  });
  root.querySelector('#wp-class-add')?.addEventListener('click', add);

  for (const button of root.querySelectorAll<HTMLElement>('[data-token-remove]')) {
    button.addEventListener('click', () => {
      const token = button.dataset.tokenRemove!;
      host.applyClasses(node.id, removeClassToken(node.classList, token));
    });
  }
}