import { expect, test, type Page } from '@playwright/test';

/**
 * 类名输入框的补全：交给真浏览器验「输入 → 候选 → Tab 收下 → Enter 生效」，
 * 单测只能证明候选表算得对，证明不了键盘能走通。
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  // 空节点的盒高是 0，点击命不中；直接走内置命令选中（和点选同一条渲染路径）
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    app.runCommand('element:insert', { tag: 'section' });
    app.runCommand('element:insert', { tag: 'p' });
    const ids = Array.from(document.querySelectorAll('#wp-canvas [data-wp-id]')).map((el) => el.getAttribute('data-wp-id')!);
    app.runCommand('node:select', { id: ids[ids.length - 1] });
  });
  await page.waitForSelector('#wp-class-input');
}

/** 选中节点当前的类名（直接读画布 DOM，渲染后就是真相） */
async function classesOfSelection(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const app = (window as any).__wpEditor;
    const el = document.querySelector(`#wp-canvas [data-wp-id="${app.getSelectionId()}"]`);
    return el ? Array.from(el.classList) : [];
  });
}

test.describe('类名补全', () => {
  test('敲前缀给候选，Tab 收下整条，Enter 落到节点上', async ({ page }) => {
    await boot(page);
    const input = page.locator('#wp-class-input');
    const items = page.locator('#wp-class-suggest .wp-suggest-item');

    await input.click();
    await input.type('p-4');
    await expect(items.first()).toContainText('p-4');

    // Tab = 收下第一条，并补一个空格，方便接着敲下一个类名
    await input.press('Tab');
    await expect(input).toHaveValue('p-4 ');

    await input.press('Enter');
    await expect.poll(() => classesOfSelection(page)).toContain('p-4');
  });

  test('只写变体时给出该变体下的常用类，选择后带冒号', async ({ page }) => {
    await boot(page);
    const input = page.locator('#wp-class-input');
    await input.click();
    await input.type('md:');
    await expect(page.locator('#wp-class-suggest .wp-suggest-item').first()).toContainText('md:');
    await input.press('Tab');
    await expect(input).toHaveValue(/^md:\S+ $/);
  });

  test('候选只在前缀匹配时出现，Esc 关掉', async ({ page }) => {
    await boot(page);
    const input = page.locator('#wp-class-input');
    await input.click();
    await input.type('bg-te');
    await expect(page.locator('#wp-class-suggest .wp-suggest-item').first()).toContainText('bg-teal');
    await input.press('Escape');
    await expect(page.locator('#wp-class-suggest')).toBeHidden();
  });
});