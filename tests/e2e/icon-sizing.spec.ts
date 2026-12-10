import { expect, test, type Page } from '@playwright/test';

/**
 * 注入型图标的尺寸：插件给的是裸 `<svg viewBox>`，没有类名时在 flex/grid 按钮里
 * 会被压成 0×0（「传了图标但什么都不显示」）。`ensureIconSvg()` 负责补 `wp-icon`
 * 与固有尺寸，这里量真实布局确认不是 0。
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.addSlot);
}

test('顶栏插槽按钮里的裸 SVG 有实际尺寸', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    app.addSlot({
      id: 'probe-icon',
      slot: 'header',
      order: 99,
      button: {
        label: '',
        title: '探测',
        icon: '<svg viewBox="0 0 24 24"><path stroke="currentColor" d="M4 12h16"/></svg>',
        onClick: () => {}
      }
    });
    app.refreshSlot('header');
  });

  const svg = page.locator('[data-slot-item="probe-icon"] button svg');
  await expect(svg).toHaveCount(1);
  const box = await svg.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(8);
  expect(box?.height ?? 0).toBeGreaterThan(8);
  // 归一化后应该带上尺寸类
  await expect(svg).toHaveClass(/wp-icon/);
});

test('填色图标也看得见（不被 .wp-icon 的 fill:none 清空）', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    app.addSlot({
      id: 'probe-fill',
      slot: 'header',
      order: 98,
      button: {
        label: '',
        title: '填色探测',
        icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="currentColor"/></svg>',
        onClick: () => {}
      }
    });
    app.refreshSlot('header');
  });

  const circle = page.locator('[data-slot-item="probe-fill"] button svg circle');
  await expect(circle).toHaveCount(1);
  expect(await circle.evaluate((el) => getComputedStyle(el).fill)).not.toBe('none');
});