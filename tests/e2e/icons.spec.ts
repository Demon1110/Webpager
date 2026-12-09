import { expect, test, type Page } from '@playwright/test';

/**
 * 图标插件：真浏览器里走一遍「开面板 → 搜索 → 点图标 → 画布上出现 img」。
 *
 * Iconify 走 `page.route` 打桩：真网络在 CI 里既慢又不稳，而这条链路要验的是
 * 「请求拼对 + 结果渲染 + 插入落到节点树」，不是 Iconify 自己靠不靠谱。
 */

const SEARCH_BODY = { icons: ['mdi:home', 'mdi:home-outline', 'tabler:home'], total: 42 };
const COLLECTION_BODY = {
  width: 24,
  height: 24,
  icons: {
    home: { body: '<path d="M12 3 2 12h3v9h14v-9h3z"/>' },
    'home-outline': { body: '<path d="M12 5 3.6 12.6H6V19h12v-6.4h2.4z"/>' }
  }
};

async function stubIconify(page: Page): Promise<void> {
  await page.route('https://api.iconify.design/**', async (route) => {
    const url = route.request().url();
    const body = url.includes('/search?') ? SEARCH_BODY : COLLECTION_BODY;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
}

test.describe('图标库', () => {
  test('搜索后点图标，画布上出现带 assetId 的 img', async ({ page }) => {
    await stubIconify(page);
    await boot(page);

    await page.click('[data-panel-tab="icons"]');
    const search = page.locator('.wp-icons-search');
    await expect(search).toBeVisible();

    await search.fill('home');
    await search.press('Enter');
    const items = page.locator('.wp-icons-item');
    await expect(items).toHaveCount(3);
    await expect(page.locator('.wp-icons-status')).toContainText('42');

    await page.click('.wp-icons-item[data-icon="mdi:home"]');
    await expect(page.locator('.wp-icons-status')).toContainText('已插入');

    // 画布上的 img 必须是素材库那一份（assetId 存在、src 是本地 blob 或素材地址）
    const info = await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      const img = Array.from(document.querySelectorAll<HTMLImageElement>('#wp-canvas img')).pop();
      const id = img?.closest('[data-wp-id]')?.getAttribute('data-wp-id') ?? null;
      const node = id ? app.Nodes.get(id) : null;
      return {
        tag: node?.tag ?? null,
        assetId: node?.assetId ?? null,
        width: node?.attrs?.width ?? null,
        alt: node?.attrs?.alt ?? null,
        hasSrc: Boolean(img?.getAttribute('src'))
      };
    });
    expect(info.tag).toBe('img');
    expect(info.assetId).toBeTruthy();
    expect(info.width).toBe('24');
    expect(info.alt).toBe('home');
    expect(info.hasSrc).toBe(true);
  });

  test('面板重绘（切走再切回）后搜索词还在', async ({ page }) => {
    await stubIconify(page);
    await boot(page);

    await page.click('[data-panel-tab="icons"]');
    const search = page.locator('.wp-icons-search');
    await search.fill('home');
    await search.press('Enter');
    await expect(page.locator('.wp-icons-item')).toHaveCount(3);

    await page.click('[data-panel-tab="library"]');
    await page.click('[data-panel-tab="icons"]');
    await expect(page.locator('.wp-icons-search')).toHaveValue('home');
    await expect(page.locator('.wp-icons-item')).toHaveCount(3);
  });
});