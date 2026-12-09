import { expect, test, type Page } from '@playwright/test';

/**
 * 图标插件：真浏览器里走一遍「开面板 → 默认浏览 mdi → 输入过滤 → 点图标 → 画布上出现 img」。
 *
 * Iconify 走 `page.route` 打桩：真网络在 CI 里既慢又不稳，而这条链路要验的是
 * 「请求拼对 + 过滤只在本地 + 插入落到节点树」，不是 Iconify 自己靠不靠谱。
 */

const COLLECTION_NAMES = ['home', 'home-outline', 'menu', 'arrow-left'];

async function stubIconify(page: Page): Promise<{ hits: () => number }> {
  let hits = 0;
  await page.route('https://api.iconify.design/**', async (route) => {
    hits += 1;
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/collection')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ prefix: url.searchParams.get('prefix'), total: COLLECTION_NAMES.length, uncategorized: COLLECTION_NAMES })
      });
      return;
    }
    const names = (url.searchParams.get('icons') ?? '').split(',').filter(Boolean);
    const icons = Object.fromEntries(names.map((name) => [name, { body: `<path d="M0 0" data-name="${name}"/>` }]));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ width: 24, height: 24, icons })
    });
  });
  return { hits: () => hits };
}

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
}

test.describe('图标库', () => {
  test('打开面板就列出 mdi 图标，输入框本地过滤，点一下插入', async ({ page }) => {
    await stubIconify(page);
    await boot(page);

    await page.click('[data-panel-tab="icons"]');
    // 不输入任何东西也有图标
    await expect(page.locator('.wp-icons-item')).toHaveCount(COLLECTION_NAMES.length);
    await expect(page.locator('.wp-icons-status')).toContainText('mdi');

    const search = page.locator('.wp-icons-search');
    await search.fill('home');
    await expect(page.locator('.wp-icons-item')).toHaveCount(2);
    await expect(page.locator('.wp-icons-status')).toContainText('命中 2 个');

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

  test('面板重绘（切走再切回）后过滤词与结果都还在', async ({ page }) => {
    await stubIconify(page);
    await boot(page);

    await page.click('[data-panel-tab="icons"]');
    const search = page.locator('.wp-icons-search');
    await search.fill('home');
    await expect(page.locator('.wp-icons-item')).toHaveCount(2);

    await page.click('[data-panel-tab="library"]');
    await page.click('[data-panel-tab="icons"]');
    await expect(page.locator('.wp-icons-search')).toHaveValue('home');
    await expect(page.locator('.wp-icons-item')).toHaveCount(2);
  });

  test('刷新页面后从 IndexedDB 出图标，不再请求 Iconify', async ({ page }) => {
    const stub = await stubIconify(page);
    await boot(page);
    await page.click('[data-panel-tab="icons"]');
    await expect(page.locator('.wp-icons-item')).toHaveCount(COLLECTION_NAMES.length);
    const afterFirstOpen = stub.hits();
    expect(afterFirstOpen).toBeGreaterThan(0);

    await page.reload();
    await page.waitForSelector('#wp-canvas');
    await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
    await page.click('[data-panel-tab="icons"]');
    // 名字表 + 首屏图形都来自持久缓存：一个网络请求都不该再有
    await expect(page.locator('.wp-icons-item')).toHaveCount(COLLECTION_NAMES.length);
    expect(stub.hits()).toBe(afterFirstOpen);
  });
});