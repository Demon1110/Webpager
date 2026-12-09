import { expect, test, type Page } from '@playwright/test';

/**
 * 素材库的持久化与去重，只能在真浏览器里验：
 * IndexedDB、`crypto.subtle`、`createImageBitmap`、canvas.toBlob 在 jsdom 里都没真实现。
 *
 * 回归的是「刷新一下就没了」：字节原本只活在内存 Map 里，
 * 工程 JSON 存了 `assetId`，重开页面却找不到图，画布和缩略图双双空白。
 */

/** 1×1 透明 PNG：够真实（能解码、能转 webp），体积极小 */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** base64 → 在页面里造 File 塞进 input（不依赖 @types/node 的 Buffer） */
async function upload(page: Page, name: string): Promise<void> {
  await page.evaluate(
    ([base64, fileName]) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const input = document.querySelector<HTMLInputElement>('#wp-file-asset')!;
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], fileName, { type: 'image/png' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [PNG_BASE64, name] as const
  );
}

async function uploadAndWait(page: Page, name = 'dot.png'): Promise<void> {
  await upload(page, name);
  // 入库是异步的（转码 + 哈希 + 落盘），等面板出现卡片
  await expect(page.locator('#wp-frag-list [data-asset]').first()).toBeVisible({ timeout: 8000 });
}

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  await page.waitForFunction(() => (window as any).__wpEditor?.app?.state === 'ready' || true);
}

async function openAssets(page: Page): Promise<void> {
  await page.click('[data-panel-tab="assets"]');
  await expect(page.locator('#wp-asset-upload')).toBeVisible();
}

test.describe('素材库', () => {
  test('上传后画布出图，刷新页面素材与图片都还在', async ({ page }) => {
    await boot(page);
    await openAssets(page);
    await uploadAndWait(page);
    await expect(page.locator('#wp-frag-list [data-asset]')).toHaveCount(1);
    // 点卡片才插进画布（上传只是进素材库）
    await page.click('#wp-frag-list [data-asset]');

    // 画布上的 img 用 object URL 预览，且真的解码出来了
    await expect
      .poll(() => page.evaluate(() => {
        const img = document.querySelector<HTMLImageElement>('#wp-canvas img');
        return { src: img?.getAttribute('src') ?? '', loaded: (img?.naturalWidth ?? 0) > 0 };
      }))
      .toMatchObject({ src: expect.stringMatching(/^blob:/), loaded: true });

    // 等存档落盘（persist 有 600ms 防抖），否则刷新会把这次插入丢掉
    await expect(page.locator('#wp-status')).toContainText('已保存', { timeout: 5000 });
    // 刷新：工程从 IndexedDB 恢复，素材字节从素材库自己那个 IDB 库回填
    await page.reload();
    await page.waitForSelector('#wp-canvas');
    await openAssets(page);

    await expect(page.locator('#wp-frag-list [data-asset]')).toHaveCount(1, { timeout: 8000 });
    await expect
      .poll(() => page.evaluate(() => {
        const img = document.querySelector<HTMLImageElement>('#wp-canvas img');
        return { src: img?.getAttribute('src') ?? '', loaded: (img?.naturalWidth ?? 0) > 0 };
      }))
      .toMatchObject({ src: expect.stringMatching(/^blob:/), loaded: true });
  });

  test('同一张图传两次只留一条（按内容去重）', async ({ page }) => {
    await boot(page);
    await openAssets(page);
    await uploadAndWait(page);
    // 文件名不同、字节相同：去重看的是内容，不是名字
    await upload(page, 'dot-again.png');

    // 等一会儿再断言：去重是异步的，直接数太快会误判
    await page.waitForTimeout(1500);
    await expect(page.locator('#wp-frag-list [data-asset]')).toHaveCount(1);
  });

  test('从链接添加：只存地址，卡片标「外链」', async ({ page }) => {
    await boot(page);
    await openAssets(page);
    // 用 dev server 自己的静态资源当远端图，避免外网依赖
    const url = new URL('/@vite/client', page.url()).toString();
    await page.fill('#wp-asset-url', url);
    await page.click('#wp-asset-url-add');

    await expect(page.locator('#wp-frag-list [data-asset]')).toHaveCount(1, { timeout: 8000 });
    await expect(page.locator('#wp-frag-list [data-asset]')).toContainText('外链');
    // 库里的记录是 url 来源，没有本地字节
    const origin = await page.evaluate(() => {
      const assets = (window as any).__wpEditor.currentProject().assets as Record<string, { origin: string; sourceUrl?: string }>;
      return Object.values(assets)[0];
    });
    expect(origin.origin).toBe('url');
    expect(origin.sourceUrl).toContain('/@vite/client');
  });
});