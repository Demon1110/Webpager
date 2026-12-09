/**
 * 无障碍第二轮：读屏播报（选中变化）+ 模态 `inert` 背景。
 *
 * 这两个点到这一版才补，原因是它们都需要「读屏真的能收到什么」这层语义，
 * 而 axe 只扫静态标记——播报是行为，`inert` 是运行时状态，都只能靠脚本断言。
 * 设计说明见 `docs/arch/2026-12-08-a11y.md` §三（原 3、6 条）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { ModalManager } from '../src/editor/api/modal';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import { announce, announcerOf, clearAnnouncer, selectionLabel } from '../src/editor/ui/announcer';

const apps: EditorApp[] = [];

function mount(withHeading = false) {
  const host = document.createElement('div');
  document.body.append(host);
  const project = createEmptyProject('a11y-announcer');
  if (withHeading) {
    project.pages[0]!.root.children!.push(
      createElementNode('section', {
        children: [createElementNode('h2', { children: [createTextNode('第一段标题文字')] })]
      })
    );
  }
  const app = new EditorApp(host, project);
  apps.push(app);
  return { app, host, project };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
  }
  document.body.innerHTML = '';
});

describe('播报活区', () => {
  it('整页只有一块，带 status / polite / atomic', () => {
    const root = document.createElement('div');
    document.body.append(root);
    announce(root, '一');
    announce(root, '二');
    const regions = root.querySelectorAll('.wp-css-announcer');
    expect(regions).toHaveLength(1);
    expect(regions[0].getAttribute('role')).toBe('status');
    expect(regions[0].getAttribute('aria-live')).toBe('polite');
    expect(regions[0].getAttribute('aria-atomic')).toBe('true');
    expect(regions[0].textContent).toBe('二');
  });

  it('重复同一句不重写 DOM（避免画布重绘把同一节点念两遍）', () => {
    const root = document.createElement('div');
    document.body.append(root);
    announce(root, '已取消选中');
    const live = announcerOf(root);
    let mutations = 0;
    const observer = new MutationObserver(() => {
      mutations += 1;
    });
    observer.observe(live, { childList: true, characterData: true, subtree: true });
    announce(root, '已取消选中');
    observer.disconnect();
    expect(mutations).toBe(0);
  });

  it('销毁时清掉活区，不留残骸在宿主容器里', () => {
    const root = document.createElement('div');
    document.body.append(root);
    announce(root, '一');
    clearAnnouncer(root);
    expect(root.querySelector('.wp-css-announcer')).toBeNull();
  });
});

describe('选中播报', () => {
  it('选中 h2 时念「已选中 h2 · 第 2 层 · 文字」', () => {
    const { app, host, project } = mount(true);
    const section = project.pages[0]!.root.children![0] as { children: Array<{ id: string }> };
    const heading = section.children[0]!;

    app.Selection.set(heading.id);

    const text = host.querySelector('.wp-css-announcer')?.textContent ?? '';
    expect(text).toContain('已选中');
    expect(text).toContain('h2');
    expect(text).toContain('第 2 层');
    expect(text).toContain('第一段标题文字');
  });

  it('取消选中也播一句，否则读屏不知道 Esc 生效了', () => {
    const { app, host, project } = mount(true);
    const section = project.pages[0]!.root.children![0] as { children: Array<{ id: string }> };
    app.Selection.set(section.children[0]!.id);
    app.Selection.clear();
    expect(host.querySelector('.wp-css-announcer')?.textContent).toBe('已取消选中');
  });

  it('层级从页面根算起：根的直接子节点是第 1 层', () => {
    const node = createElementNode('div');
    expect(selectionLabel(node, 1)).toBe('div · 第 1 层');
    expect(selectionLabel(createTextNode('纯文本'), 3)).toBe('文本 · 第 3 层 · 「纯文本」');
  });

  it('长文本截断到 24 字，避免把层级信息挤出朗读窗口', () => {
    const label = selectionLabel(createTextNode('甲'.repeat(100)), 1);
    expect(label).toContain(`${'甲'.repeat(24)}…`);
  });
});

describe('模态背景 inert', () => {
  it('打开时宿主容器不可达，关闭后还原', () => {
    const { app, host } = mount();
    app.Modal.open({ title: '确认', content: '内容' });

    expect(host.hasAttribute('inert')).toBe(true);
    // 不能把 body 自己也标 inert，否则弹窗本身也读不到
    expect(document.body.hasAttribute('inert')).toBe(false);
    expect(document.querySelector('.wp-api-modal-overlay')?.hasAttribute('inert')).toBe(false);

    app.Modal.close();
    expect(host.hasAttribute('inert')).toBe(false);
  });

  it('嵌套弹窗：上层把下层弹窗也设为 inert，逐层还原', () => {
    const { app, host } = mount();
    app.Modal.open({ title: 'A', content: 'a' });
    const overlayA = document.querySelector<HTMLElement>('.wp-api-modal-overlay')!;

    const second = new ModalManager();
    second.setHost(document.body);
    second.open({ title: 'B', content: 'b' });

    // A 的弹窗挂在编辑器 portal 里，B 把整个 portal 标成 inert：A 是「经由祖先」不可达，
    // 所以查 closest 而不是只看自己的属性
    expect(overlayA.closest('[inert]')).not.toBeNull();

    second.close();
    expect(overlayA.closest('[inert]')).toBeNull();
    // A 还开着：背景依然是不可达状态
    expect(host.hasAttribute('inert')).toBe(true);

    app.Modal.close();
    expect(host.hasAttribute('inert')).toBe(false);
  });
});