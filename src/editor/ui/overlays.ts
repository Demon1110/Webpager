/**
 * 轻量浮层：toast（2.4s 自动消失）与 drawer（右侧滑出报告/设置面板）。
 *
 * 抽成独立模块的原因有三：
 * 1. `app.ts` 已经顶到行数预算，这两块是纯 DOM 渲染，能被无痛搬走；
 * 2. 无障碍属性（`role=status` / `aria-live` / Esc 关闭 / 焦点归还）集中在一处，
 *    以后加 announce 之类的能力不用再翻 5000 行的门面类；
 * 3. 挂载点由调用方传入（编辑器实例的 portal），保持「谁创建谁清理」。
 */

export interface DrawerItem {
  title: string;
  body: string;
  tone?: 'warn' | 'error';
}

/** 返回 teardown，便于实例销毁时提前撤掉定时器与监听 */
export type Teardown = () => void;

const TOAST_MS = 2400;

/** 状态广播型提示：`role=status` + `aria-live=polite`，屏幕阅读器会在空闲时念出来 */
export function showToast(portal: HTMLElement, text: string): Teardown {
  const el = document.createElement('div');
  el.className = 'wp-toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.textContent = text;
  portal.append(el);
  const timer = window.setTimeout(() => el.remove(), TOAST_MS);
  return () => {
    window.clearTimeout(timer);
    el.remove();
  };
}

/**
 * 非模态抽屉：`role=dialog` + 可读名称，Esc 关闭并把焦点还回去。
 * 同一挂载点只保留一个，新开时会先移除旧的（调用方负责调用旧 teardown）。
 */
export function showDrawer(
  portal: HTMLElement,
  title: string,
  items: DrawerItem[],
  options: { closeLabel?: string } = {}
): Teardown {
  portal.querySelector('.wp-drawer')?.remove();
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const el = document.createElement('section');
  el.className = 'wp-drawer';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', title);
  el.tabIndex = -1;

  const header = document.createElement('header');
  const label = document.createElement('span');
  label.textContent = title;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'wp-icon-btn';
  closeBtn.setAttribute('aria-label', options.closeLabel ?? '关闭');
  closeBtn.textContent = '×';
  header.append(label, closeBtn);

  const list = document.createElement('ul');
  for (const item of items) {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = item.title;
    const desc = document.createElement('span');
    desc.textContent = item.body;
    // 语气色走类名而不是内联色值，主题层才能覆盖
    if (item.tone) desc.className = `wp-drawer-tone-${item.tone}`;
    li.append(code, desc);
    list.append(li);
  }

  el.append(header, list);

  const dispose: Teardown = () => {
    document.removeEventListener('keydown', onKey, true);
    el.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
  };
  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      dispose();
    }
  }

  closeBtn.addEventListener('click', dispose);
  document.addEventListener('keydown', onKey, true);
  portal.append(el);
  el.focus();
  return dispose;
}