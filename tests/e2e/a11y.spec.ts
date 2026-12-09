import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * 可访问性扫描（axe-core）。
 *
 * 只扫 `wcag2a` / `wcag2aa` / `wcag21a` / `wcag21aa` 四档 —— AAA 里的对比度 7:1
 * 对一个工具型后台不是合理目标。
 *
 * 规则放行清单放在 `ALLOWED` 里，每条都必须写清「为什么现在不能修」；
 * 做不到就别放行，宁可让用例红着。—— 放行清单本身也是一份待办。
 */
const ALLOWED = new Map<string, string>([
  // 编辑器是三栏工作台，没有「主内容」的概念：rail / canvas / inspector 是平等的工作区
  ['landmark-one-main', '编辑器外壳不是文档型页面，没有唯一 main 语义'],
  ['page-has-heading-one', '同上：h1 属于被编辑的站点内容，不属于编辑器外壳'],
  ['region', '外壳的 aside/nav/main 已显式声明，axe 仍按「所有内容必须在 landmark 内」报，误报为主']
]);

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  // 有内容才扫得到「画布节点上的按钮」这类问题
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    app.runCommand('element:insert', { tag: 'section' });
    app.runCommand('element:insert', { tag: 'p' });
  });
  await page.waitForSelector('#wp-canvas [data-wp-id]', { state: 'attached' });
}

function report(violations: { id: string; impact?: string | null; nodes: unknown[]; help: string }[]): string {
  return violations
    .map((v) => `- [${v.impact ?? 'n/a'}] ${v.id}（${v.nodes.length} 处）：${v.help}`)
    .join('\n');
}

test.describe('可访问性', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('编辑态没有未放行的 axe 违规', async ({ page }) => {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const blocking = results.violations.filter((v) => !ALLOWED.has(v.id));
    expect(blocking, `\n${report(blocking)}\n`).toEqual([]);
  });

  test('只读态同样干净（角标 / 禁用态不该引入新问题）', async ({ page }) => {
    await page.evaluate(() => (window as any).__wpEditor.mode.set('readonly'));
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const blocking = results.violations.filter((v) => !ALLOWED.has(v.id));
    expect(blocking, `\n${report(blocking)}\n`).toEqual([]);
  });

  test('弹窗打开时：焦点在面板内、语义正确、无违规', async ({ page }) => {
    // 用内置命令走「粘贴建片段」入口，拿到真实弹窗
    await page.locator('#wp-rail-paste').click();
    await page.waitForSelector('.wp-modal', { state: 'visible' });

    const dialog = page.locator('.wp-modal').first();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    // 打开后焦点应该在弹窗里（焦点陷阱的第一步）
    const focusInside = await page.evaluate(() => {
      const modal = document.querySelector('.wp-modal');
      return !!modal && !!document.activeElement && modal.contains(document.activeElement);
    });
    expect(focusInside).toBe(true);

    const results = await new AxeBuilder({ page }).include('.wp-modal').withTags(['wcag2a', 'wcag2aa']).analyze();
    const blocking = results.violations.filter((v) => !ALLOWED.has(v.id));
    expect(blocking, `\n${report(blocking)}\n`).toEqual([]);
  });
});