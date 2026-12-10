import { expect, test, type Page } from '@playwright/test';

/**
 * 图标插件：真浏览器里走一遍「开面板 → 默认浏览 mdi → 输入过滤 → 点图标 / 拖到画布 → 画布上出现原生 svg」。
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

    // 画布上的图标是原生 svg（不是 img，也不进素材库），图形整颗留在 svg 里（不拆子节点）
    const info = await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      const svg = Array.from(document.querySelectorAll<SVGSVGElement>('#wp-canvas svg')).pop();
      const id = svg?.closest('[data-wp-id]')?.getAttribute('data-wp-id') ?? null;
      const node = id ? app.Nodes.get(id) : null;
      return {
        tag: node?.tag ?? null,
        assetId: node?.assetId ?? null,
        width: node?.attrs?.width ?? null,
        viewBox: node?.attrs?.viewBox ?? null,
        inlineColor: node?.inlineStyle?.color ?? null,
        children: node ? node.children : 'no-node',
        domChildren: svg ? svg.children.length : 0,
        imgCount: document.querySelectorAll('#wp-canvas img').length
      };
    });
    expect(info.tag).toBe('svg');
    expect(info.assetId).toBeNull();
    expect(info.width).toBe('24');
    expect(info.viewBox).toBe('0 0 24 24');
    expect(info.inlineColor).toBeNull(); // 不写内联颜色
    expect(info.children).toBeNull(); // 惰性子树：svg 就是最小节点单位
    expect(info.domChildren).toBe(1); // 画布上照样能看到图形
    expect(info.imgCount).toBe(0);
  });

  test('把图标拖到画布指定位置：落在该容器的落点下标上，且不会再被 click 多插一个', async ({ page }) => {
    await stubIconify(page);
    await boot(page);

    // 先准备一个容器，拖到它的下边缘
    await page.evaluate(() => (window as any).__wpEditor.runCommand('fragment:insert', { fragmentId: 'text-block' }));
    const targetId = await page.evaluate(
      () => document.querySelector<HTMLElement>('#wp-canvas .wp-page > [data-wp-id]')!.dataset.wpId!
    );
    const targetBox = (await page.locator(`#wp-canvas [data-wp-id="${targetId}"]`).boundingBox())!;

    await page.click('[data-panel-tab="icons"]');
    const tile = page.locator('.wp-icons-item[data-icon="mdi:home"]');
    await expect(tile).toBeVisible();
    const tileBox = (await tile.boundingBox())!;

    // 手动走一遍指针序列：按下 → 分步移动到容器中间（中心带 = 放进这个容器）→ 松手
    const from = { x: tileBox.x + tileBox.width / 2, y: tileBox.y + tileBox.height / 2 };
    const to = { x: targetBox.x + targetBox.width / 2, y: targetBox.y + targetBox.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step += 1) {
      await page.mouse.move(from.x + ((to.x - from.x) * step) / 10, from.y + ((to.y - from.y) * step) / 10);
    }
    // 拖到一半的 ghost 只显示图标名，不显示一堆 data URI / svg 代码
    const ghost = page.locator('.wp-drag-ghost');
    await expect(ghost).toHaveCount(1);
    await expect(ghost.locator('.wp-drag-ghost-name')).toHaveText('mdi:home');
    expect((await ghost.locator('.wp-drag-ghost-ico').innerText()).trim()).toBe('');
    await page.mouse.up();

    const info = await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      const svgs = Array.from(document.querySelectorAll('#wp-canvas svg'));
      const id = svgs.at(-1)?.closest('[data-wp-id]')?.getAttribute('data-wp-id') ?? null;
      const node = id ? app.Nodes.get(id) : null;
      // 落点可能是这个容器本身，也可能是它内部更贴手的子容器：把祖先链一起带出来
      const ancestors: string[] = [];
      let cursor = id ? app.Nodes.parent(id) : null;
      while (cursor) {
        ancestors.push(cursor.id);
        cursor = app.Nodes.parent(cursor.id);
      }
      return {
        count: svgs.length,
        tag: node?.tag ?? null,
        ancestors
      };
    });
    expect(info.tag).toBe('svg');
    expect(info.count).toBe(1); // 拖完不会再被 click 补一个
    expect(info.ancestors).toContain(targetId);

    // 图标只写节点，不进素材库（尤其不能留下一条内容为空的记录）
    const assets = await page.evaluate(() => (window as any).__wpEditor.Assets.list().length);
    expect(assets).toBe(0);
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