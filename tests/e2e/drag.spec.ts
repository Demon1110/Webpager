import { expect, test, type Page } from '@playwright/test';

/**
 * 画布拖拽：真浏览器里量布局，验证「落点算得对、视觉跟着走、随时能退出」。
 *
 * jsdom 拿不到 getBoundingClientRect，横向网格与边缘带这两条规则只能在这里验。
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  // 空工程没有 `.wp-page`（序列化结果为空），用例插完块后再等它出现
}

/** 页面根的直接子节点 id（顺序即模型顺序） */
async function rootChildIds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('#wp-canvas .wp-page > [data-wp-id]')).map(
      (el) => el.dataset.wpId!
    )
  );
}

async function boxOf(page: Page, id: string) {
  return (await page.locator(`#wp-canvas [data-wp-id="${id}"]`).boundingBox())!;
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
  }
  await page.mouse.up();
}

test.describe('画布拖拽', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('只读模式按下去不起拖（不出现 ghost，模型不动）', async ({ page }) => {
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
    });
    await expect.poll(() => rootChildIds(page)).toHaveLength(2);
    await page.evaluate(() => (window as any).__wpEditor.mode.set('readonly'));

    const before = await rootChildIds(page);
    const aBox = await boxOf(page, before[0]!);
    await drag(page, { x: aBox.x + aBox.width / 2, y: aBox.y + 20 }, { x: aBox.x + aBox.width / 2, y: 120 });

    await expect(page.locator('body.wp-is-dragging')).toHaveCount(0);
    await expect(page.locator('.wp-portal .wp-drag-ghost')).toHaveCount(0);
    expect(await rootChildIds(page)).toEqual(before);
  });

  test('同父下移：把第一块拖到第二块的下边缘，顺序变成 [B,A,C]（不能落成 [B,C,A]）', async ({ page }) => {
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
    });
    await expect.poll(() => rootChildIds(page)).toHaveLength(3);
    await page.waitForSelector('#wp-canvas .wp-page');
    const [a, b, c] = await rootChildIds(page);
    const aBox = await boxOf(page, a!);
    const bBox = await boxOf(page, b!);

    // 落在 B 的下边缘带里：那里代表「插到 B 之后」，而不是「进 B 里面」
    await drag(
      page,
      { x: aBox.x + aBox.width / 2, y: aBox.y + aBox.height / 2 },
      { x: bBox.x + bBox.width / 2, y: bBox.y + bBox.height - 8 }
    );

    await expect.poll(() => rootChildIds(page)).toEqual([b, a, c]);
    await expect(page.locator('.wp-portal .wp-drag-ghost')).toHaveCount(0);
  });

  test('横向网格：拖到第二张卡左缘，插到卡 1 与卡 2 之间（旧实现下标恒为 0）', async ({ page }) => {
    // 先插一个正文块当被拖对象（空 section 高度为 0，点不中），再插网格片段
    await page.evaluate(() => (window as any).__wpEditor.runCommand('fragment:insert', { fragmentId: 'text-block' }));
    await page.evaluate(() => (window as any).__wpEditor.runCommand('fragment:insert', { fragmentId: 'feature-cards' }));
    await page.waitForSelector('#wp-canvas [class*="wp-f-feature-cards"]');

    await expect.poll(() => rootChildIds(page)).toHaveLength(2);
    const ids = await rootChildIds(page);
    const sectionId = ids[0]!;

    // 网格是片段内部的一层，不是页面根子节点：按它的类名找
    await page.waitForSelector('#wp-canvas [class*="wp-f-feature-cards"]');
    const gridId = await page.evaluate(() => {
      const grid = Array.from(document.querySelectorAll<HTMLElement>('#wp-canvas [data-wp-id]')).find((el) =>
        el.className.includes('grid-cols-3')
      );
      return grid?.dataset.wpId ?? '';
    });
    expect(gridId).not.toBe('');

    // 网格里三张卡的盒子：直接子元素就是卡片
    const cards = await page.evaluate((grid) => {
      const el = document.querySelector<HTMLElement>(`#wp-canvas [data-wp-id="${grid}"]`)!;
      return Array.from(el.children)
        .filter((child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.wpId)
        .map((child) => {
          const rect = child.getBoundingClientRect();
          return { id: child.dataset.wpId!, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        });
    }, gridId);

    expect(cards.length).toBe(3);
    const first = cards[0]!;
    const second = cards[1]!;
    // 三张卡必须是横排：同一行
    expect(Math.abs(first.top - second.top)).toBeLessThan(8);
    expect(second.left).toBeGreaterThan(first.right - 2);

    const sectionBox = await boxOf(page, sectionId);
    await drag(
      page,
      { x: sectionBox.x + sectionBox.width / 2, y: sectionBox.y + sectionBox.height / 2 },
      // 卡 2 的左边缘带（12–40px），代表「插到卡 2 前面」
      { x: second.left + 6, y: (first.top + first.bottom) / 2 }
    );

    const order = await page.evaluate((grid) => {
      const el = document.querySelector<HTMLElement>(`#wp-canvas [data-wp-id="${grid}"]`)!;
      return Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-wp-id]')).map((child) => child.dataset.wpId!);
    }, gridId);
    expect(order.indexOf(sectionId)).toBe(1);
  });

  test('把最后一块拖到第一块的上四分之一：落在页面根第一位，不塞进第一块里面', async ({ page }) => {
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      app.runCommand('fragment:insert', { fragmentId: 'hero-banner' });
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
      app.runCommand('fragment:insert', { fragmentId: 'site-header' });
    });
    await expect.poll(() => rootChildIds(page)).toHaveLength(3);
    await page.waitForSelector('#wp-canvas header');
    const [first, , last] = await rootChildIds(page);
    const firstBox = await boxOf(page, first!);
    const lastBox = await boxOf(page, last!);

    // 落点在第一块的 1/4 高度处（离顶边远大于 40px）：仍然是「插到它前面」
    await drag(
      page,
      { x: lastBox.x + lastBox.width / 2, y: lastBox.y + lastBox.height / 2 },
      { x: firstBox.x + firstBox.width / 2, y: firstBox.y + firstBox.height * 0.25 }
    );

    const ids = await rootChildIds(page);
    expect(ids).toEqual([last, first, ids[2]]);
    // 还在页面根上，没有被塞进第一块内部
    expect(await page.evaluate((id) => !!document.querySelector(`.wp-page > [data-wp-id="${id}"]`), last!)).toBe(true);
  });

  test('反向：把第一块拖到最后一块的下四分之一，落在页面根最后一位', async ({ page }) => {
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      app.runCommand('fragment:insert', { fragmentId: 'site-header' });
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
      app.runCommand('fragment:insert', { fragmentId: 'hero-banner' });
    });
    await expect.poll(() => rootChildIds(page)).toHaveLength(3);
    await page.waitForSelector('#wp-canvas .wp-page');
    const [first, second, last] = await rootChildIds(page);
    const firstBox = await boxOf(page, first!);
    const lastBox = await boxOf(page, last!);

    await drag(
      page,
      { x: firstBox.x + firstBox.width / 2, y: firstBox.y + firstBox.height / 2 },
      { x: lastBox.x + lastBox.width / 2, y: lastBox.y + lastBox.height * 0.75 }
    );

    expect(await rootChildIds(page)).toEqual([second, last, first]);
  });

  test('Esc 取消：浮层收干净、模型不动；拖动中源节点有淡出标记', async ({ page }) => {
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
      app.runCommand('fragment:insert', { fragmentId: 'text-block' });
    });
    await page.waitForSelector('#wp-canvas .wp-page');
    const before = await rootChildIds(page);
    const aBox = await boxOf(page, before[0]!);
    const bBox = await boxOf(page, before[1]!);

    await page.mouse.move(aBox.x + aBox.width / 2, aBox.y + aBox.height / 2);
    await page.mouse.down();
    for (let step = 1; step <= 6; step += 1) {
      await page.mouse.move(
        aBox.x + aBox.width / 2,
        aBox.y + aBox.height / 2 + ((bBox.y + bBox.height - 8 - (aBox.y + aBox.height / 2)) * step) / 6
      );
    }

    // 拖动中：ghost 跟上、落点框出现、被拖节点淡出
    await expect(page.locator('.wp-portal .wp-drag-ghost')).toHaveCount(1);
    await expect(page.locator('.wp-portal .wp-drop-halo')).toHaveCount(1);
    await expect(page.locator('#wp-canvas .is-drag-source')).toHaveCount(1);
    await expect(page.locator('body')).toHaveClass(/wp-is-dragging/);

    await page.keyboard.press('Escape');
    await page.mouse.up();

    await expect(page.locator('.wp-portal .wp-drag-ghost')).toHaveCount(0);
    await expect(page.locator('.wp-portal .wp-drop-halo')).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveClass(/wp-is-dragging/);
    expect(await rootChildIds(page)).toEqual(before);
  });

  test('拖动中 esc 之后松手不会补一次落点（不会多出节点）', async ({ page }) => {
    await page.evaluate(() => (window as any).__wpEditor.runCommand('fragment:insert', { fragmentId: 'text-block' }));
    await page.waitForSelector('#wp-canvas .wp-page');
    const countBefore = await page.evaluate(() => (window as any).__wpEditor.nodeCount());
    const id = (await rootChildIds(page))[0]!;
    const box = await boxOf(page, id);
    const card = (await page.locator('#wp-frag-list [data-fragment]').first().boundingBox())!;

    await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: card.x + card.width / 2, y: card.y + card.height / 2 });
    // 拖回左栏（画布外）：按 outside 取消，不该新增节点
    expect(await page.evaluate(() => (window as any).__wpEditor.nodeCount())).toBe(countBefore);
  });
});