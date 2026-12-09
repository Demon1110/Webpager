import { expect, test, type Page } from '@playwright/test';

/**
 * 画布内双击改字：真浏览器验「双击进编辑 → 打字 → Enter 提交 / Esc 放弃 → 撤销能回」。
 * 这几步只有真布局与真键盘能证明（jsdom 里 contenteditable 不成立）。
 */

/** 用粘贴通道造内容：空元素没有盒高，双击命不中，也没法从检查器灌字 */
async function paste(page: Page, html: string): Promise<void> {
  await page.click('#wp-paste');
  await page.fill('#wp-paste-name', '就地改字');
  await page.fill('#wp-paste-html', html);
  await page.click('#wp-paste-insert');
}

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  await paste(page, '<section><p>原始文案</p></section>');
  await expect(page.locator('#wp-canvas p')).toHaveCount(1);
}

function paragraph(page: Page) {
  return page.locator('#wp-canvas p[data-wp-id]').last();
}

test.describe('画布内就地改字', () => {
  test('双击进入、打字、Enter 提交', async ({ page }) => {
    await boot(page);
    const p = paragraph(page);
    await p.dblclick();
    await expect(p).toHaveAttribute('contenteditable', 'true');

    await page.keyboard.press('Control+A');
    await page.keyboard.type('新的文案');
    await page.keyboard.press('Enter');

    await expect(page.locator('#wp-canvas')).toContainText('新的文案');
    await expect(p).not.toHaveAttribute('contenteditable', 'true');
  });

  test('Esc 放弃这次输入，文字回到原样', async ({ page }) => {
    await boot(page);
    const p = paragraph(page);
    await p.dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('不要这句');
    await page.keyboard.press('Escape');

    await expect(page.locator('#wp-canvas')).toContainText('原始文案');
    await expect(page.locator('#wp-canvas')).not.toContainText('不要这句');
  });

  test('整次编辑只算一次撤销', async ({ page }) => {
    await boot(page);
    const p = paragraph(page);
    await p.dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('改完这一句');
    await page.keyboard.press('Enter');
    await expect(page.locator('#wp-canvas')).toContainText('改完这一句');

    // 撤销走快捷键（`history:undo` 只注册在 keymap 上，没有同名命令）
    await page.locator('.wp-stage').click({ position: { x: 6, y: 6 } });
    await page.keyboard.press('Control+z');
    await expect(page.locator('#wp-canvas')).toContainText('原始文案');
  });

  test('含 <br> 的结构不在画布上硬改，提示去右侧面板', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('#wp-canvas');
    await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
    await paste(page, '<section><h2>第一行<br>第二行</h2></section>');
    const h2 = page.locator('#wp-canvas h2[data-wp-id]').last();
    await expect(h2).toHaveCount(1);

    await h2.dblclick();
    await expect(page.locator('.wp-toast').last()).toContainText(/纯文字|面板/);
    await expect(h2).not.toHaveAttribute('contenteditable', 'true');
  });
});