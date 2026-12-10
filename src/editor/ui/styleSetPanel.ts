/**
 * 样式集面板 View（视图层）。
 *
 * 从 app.ts 抽出的「样式集」：按作用域展示页级 / 全局 CSS 规则，支持改选择器、
 * 改声明、删规则、新增规则。宿主能力收在 StyleSetPanelHost 窄端口里，本模块不认识 EditorApp。
 */
import { View } from './View';
import {
  declsToText,
  isValidSelector,
  parseDecls,
  ruleIdOf,
  type StyleRule
} from '../model/styleSheet';
import { escapeAttr, escapeHtml } from '../util/escape';

export type StyleScope = 'page' | 'global';

export interface StyleSetPanelHost {
  t(path: string, params?: Record<string, string | number>): string;
  /** 取当前作用域下的规则副本（调用方不持有内部引用） */
  stylesOf(scope: StyleScope): StyleRule[];
  /** 写回整套规则（page / global 只给一边） */
  commitStyles(label: string, next: { page?: StyleRule[]; global?: StyleRule[] }): void;
  toast(text: string): void;
}

/** 样式集面板：模板与交互都在这里，app.ts 只留委托 */
export class StyleSetPanelView extends View<void, StyleSetPanelHost> {
  constructor(host: StyleSetPanelHost) {
    super(host);
  }

  /** 生成面板 HTML（不依赖挂载） */
  html(scope: StyleScope, open = false): string {
    const rules = this.host.stylesOf(scope);
    const t = this.host.t;
    const title = scope === 'global' ? t('全局样式集') : t('本页样式集');
    const hint =
      scope === 'global'
        ? `${t('跨页共享，导出并进 ')}<code>css/site.css</code>${t('；选择器可用 ')}<code>.wp-n-&lt;节点&gt;</code>${t('。')}`
        : `${t('只影响当前页面，导出成 ')}<code>css/pages/…css</code>${t('；选择器可用 ')}<code>.wp-n-&lt;节点&gt;</code>${t('。')}`;
    const row = (rule: StyleRule) => `
      <div class="wp-rule" data-rule-scope="${scope}" data-rule-id="${escapeAttr(rule.id)}">
        <div class="wp-rule-head">
          <input class="wp-input wp-rule-selector" data-rule-selector value="${escapeAttr(rule.selector)}" aria-label="${escapeAttr(t('选择器'))}">
          <button class="wp-icon-btn wp-icon-btn--danger" type="button" data-rule-del title="${escapeAttr(t('删除规则'))}">✕</button>
        </div>
        <textarea class="wp-textarea wp-rule-decls" data-rule-decls rows="3" spellcheck="false">${escapeHtml(
          declsToText(rule.decls)
        )}</textarea>
      </div>`;
    return `<details class="wp-section"${open ? ' open' : ''}><summary>${title} <span class="wp-chip">${rules.length}</span></summary>
      <div class="wp-section-body">
        <p class="wp-empty-hint">${hint}</p>
        ${rules.map(row).join('')}
        ${
          rules.length
            ? ''
            : `<p class="wp-empty-hint wp-rule-empty">${t('还没有规则；下面写一条选择器和声明就会立即生效。')}</p>`
        }
        <div class="wp-rule-add">
          <input class="wp-input" id="wp-rule-selector" placeholder="${escapeAttr(t('选择器，如 .hero / section > h1 / .wp-n-n_abc'))}" aria-label="${escapeAttr(t('新规则选择器'))}">
          <textarea class="wp-textarea" id="wp-rule-decls" rows="2" spellcheck="false" placeholder="color: #0f766e;&#10;font-size: 1.25rem;"></textarea>
          <button class="wp-btn" type="button" id="wp-rule-add">${t('添加规则')}</button>
        </div>
      </div>
    </details>`;
  }

  /** 绑定规则行的交互；重复调用前先清掉上一批监听 */
  bind(container: HTMLElement, scope: StyleScope, afterCommit?: () => void): void {
    this.clearListeners();
    this.bindRules(container, scope, afterCommit);
  }

  protected override onRender(): void {
    // 面板由外部容器承载，实际渲染走 html()/bind()
  }

  private bindRules(container: HTMLElement, scope: StyleScope, afterCommit?: () => void): void {
    const t = this.host.t;
    const listOf = (): StyleRule[] => this.host.stylesOf(scope);
    const writeList = (list: StyleRule[]): void => {
      this.host.commitStyles(t('编辑样式集'), scope === 'global' ? { global: list } : { page: list });
      afterCommit?.();
    };

    for (const row of container.querySelectorAll<HTMLElement>('.wp-rule')) {
      const ruleId = row.dataset.ruleId ?? '';
      const selectorInput = row.querySelector<HTMLInputElement>('[data-rule-selector]');
      const declsArea = row.querySelector<HTMLTextAreaElement>('[data-rule-decls]');
      if (selectorInput) {
        this.on(selectorInput, 'change', () => {
          const next = selectorInput.value.trim();
          if (!isValidSelector(next)) {
            this.host.toast('选择器不合法：只允许常规选择器字符，不能含 {} ; < > 或 @ 规则');
            selectorInput.value = listOf().find((rule) => rule.id === ruleId)?.selector ?? '';
            return;
          }
          const clash = listOf().some((rule) => rule.id !== ruleId && rule.selector.trim() === next);
          if (clash) {
            this.host.toast('同作用域里已有同名选择器，先改或删那条');
            return;
          }
          writeList(listOf().map((rule) => (rule.id === ruleId ? { ...rule, selector: next, id: ruleIdOf(next) } : rule)));
        });
      }
      if (declsArea) {
        this.on(declsArea, 'change', () => {
          let decls: Record<string, string>;
          try {
            decls = parseDecls(declsArea.value);
          } catch (error) {
            this.host.toast(error instanceof Error ? error.message : String(error));
            return;
          }
          const list = listOf().map((rule) => (rule.id === ruleId ? { ...rule, decls } : rule));
          if (!Object.keys(decls).length) {
            writeList(listOf().filter((rule) => rule.id !== ruleId));
            return;
          }
          writeList(list);
        });
      }
      const delBtn = row.querySelector('[data-rule-del]');
      if (delBtn) this.on(delBtn, 'click', () => writeList(listOf().filter((rule) => rule.id !== ruleId)));
    }

    const addBtn = container.querySelector('#wp-rule-add');
    if (addBtn) {
      this.on(addBtn, 'click', () => {
        const selectorInput = container.querySelector<HTMLInputElement>('#wp-rule-selector');
        const declsArea = container.querySelector<HTMLTextAreaElement>('#wp-rule-decls');
        if (!selectorInput || !declsArea) return;
        const selector = selectorInput.value.trim();
        if (!isValidSelector(selector)) {
          this.host.toast('选择器不合法：只允许常规选择器字符，不能含 {} ; < > 或 @ 规则');
          return;
        }
        let decls: Record<string, string>;
        try {
          decls = parseDecls(declsArea.value);
        } catch (error) {
          this.host.toast(error instanceof Error ? error.message : String(error));
          return;
        }
        if (!Object.keys(decls).length) {
          this.host.toast('至少写一条声明，例如 color: #0f766e;');
          return;
        }
        // 同选择器覆盖：先剔掉旧的，再追加新规则
        const base = listOf().filter((rule) => rule.selector.trim() !== selector);
        const rule: StyleRule = { id: ruleIdOf(selector), selector, decls };
        writeList([...base, rule]);
        this.host.toast(t('已添加到{scope}样式集', { scope: scope === 'global' ? t('全局') : t('本页') }));
      });
    }
  }
}
