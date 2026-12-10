import { expect, test, type Page } from '@playwright/test';

/**
 * 检查器「图层」页签（layers 插件）：选中行尾的上移 / 下移 / 拖拽把手。
 *
 * 拖拽落点由**行**决定（上 30% 前 / 下 30% 后 / 中间放进去），并且允许跨父级，
 * 所以除了同级换位，还要验「拖进另一个容器」和「拖到自己的子孙上被拒」两条。
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  // 插件页签要用户点一次才认（点过就 `tabManual`，选中变化不会把人弹回「元素设置」）
  await page.click('[data-insp-tab="plugin:layers"]');
  await page.waitForSelector('[data-layer-tree]');
}

async function rootChildIds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('#wp-canvas .wp-page > [data-wp-id]')).map(
      (el) => el.dataset.wpId!
    )
  );
}

async function insert(page: Page, ...fragmentIds: string[]): Promise<void> {
  await page.evaluate((ids) => {
    const app = (window as any).__wpEditor;
    for (const fragmentId of ids) app.runCommand('fragment:insert', { fragmentId });
  }, fragmentIds);
  await expect.poll(() => rootChildIds(page)).toHaveLength(fragmentIds.length);
}

/** 选中某个图层行（点行主体的按钮） */
async function selectRow(page: Page, nodeId: string): Promise<void> {
  const row = page.locator(`[data-layer-row="${nodeId}"]`).first();
  await row.scrollIntoViewIfNeeded();
  await row.locator('.wp-layer-main').click();
  await expect(page.locator(`[data-layer-row="${nodeId}"].is-selected`)).toHaveCount(1);
}

/** 按住拖拽把手，分步移到目标行的相对高度（0 = 行顶，1 = 行底）再松手 */
async function dragRow(page: Page, fromId: string, toId: string, ratio: number): Promise<void> {
  const grip = page.locator(`[data-layer-grip="${fromId}"]`).first();
  const target = page.locator(`[data-layer-row="${toId}"]`).first();
  await target.scrollIntoViewIfNeeded();
  const gripBox = (await grip.boundingBox())!;
  const box = (await target.boundingBox())!;
  const from = { x: gripBox.x + gripBox.width / 2, y: gripBox.y + gripBox.height / 2 };
  const to = { x: box.x + box.width / 2, y: box.y + box.height * ratio };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 8, from.y + ((to.y - from.y) * step) / 8);
  }
  await page.mouse.up();
}

test.describe('图层页签：排序工具', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('上移 / 下移 / 拖拽只出现在选中的那一行，点下移换到后一位、到头不动', async ({ page }) => {
    await insert(page, 'text-block', 'text-block', 'site-header');
    const before = await rootChildIds(page);

    // 每次插入都会选中新节点，工具只跟着选中行走
    expect(await page.locator('[data-layer-row].is-selected').count()).toBe(1);
    expect(await page.locator('[data-layer-grip]').count()).toBe(1);

    await selectRow(page, before[0]!);
    await expect(page.locator('[data-layer-grip]')).toHaveCount(1);
    await expect(page.locator('[data-layer-nudge]')).toHaveCount(2);

    await page.locator('[data-layer-nudge][data-nudge-dir="down"]').click();
    await expect.poll(() => rootChildIds(page)).toEqual([before[1], before[0], before[2]]);

    // 再点一次继续往下；第三条落到末位后再点就不动了
    await page.locator('[data-layer-nudge][data-nudge-dir="down"]').click();
    await expect.poll(() => rootChildIds(page)).toEqual([before[1], before[2], before[0]]);
    await page.locator('[data-layer-nudge][data-nudge-dir="down"]').click();
    await expect.poll(() => rootChildIds(page)).toEqual([before[1], before[2], before[0]]);
  });

  test('拖拽把手：拖到别的行上沿 → 插到它前面（跨父级也一样）', async ({ page }) => {
    await insert(page, 'text-block', 'text-block', 'site-header');
    const [a, b, c] = await rootChildIds(page);
    await selectRow(page, a!);
    await dragRow(page, a!, c!, 0.1);
    await expect.poll(() => rootChildIds(page)).toEqual([b, a, c]);
  });

  test('拖拽把手：拖到另一个区块中间 → 变成它的子节点', async ({ page }) => {
    await insert(page, 'text-block', 'text-block');
    const [a, b] = await rootChildIds(page);
    await selectRow(page, a!);
    await dragRow(page, a!, b!, 0.5);

    await expect.poll(() => rootChildIds(page)).toEqual([b]);
    const nested = await page.evaluate(
      ({ child, parent }) => !!document.querySelector(`#wp-canvas [data-wp-id="${parent}"] [data-wp-id="${child}"]`),
      { child: a!, parent: b! }
    );
    expect(nested).toBe(true);
  });

  test('拖到自己的子孙行上：标成放不了，松手不改结构', async ({ page }) => {
    await insert(page, 'text-block');
    const [a] = await rootChildIds(page);
    const inner = await page.evaluate((id) => {
      const el = document.querySelector<HTMLElement>(`#wp-canvas [data-wp-id="${id}"] [data-wp-id]`);
      return el?.dataset.wpId ?? '';
    }, a!);
    expect(inner).not.toBe('');

    await selectRow(page, a!);
    const grip = page.locator(`[data-layer-grip="${a}"]`).first();
    const target = page.locator(`[data-layer-row="${inner}"]`).first();
    await target.scrollIntoViewIfNeeded();
    const gripBox = (await grip.boundingBox())!;
    const box = (await target.boundingBox())!;
    await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
    await page.mouse.down();
    for (let step = 1; step <= 6; step += 1) {
      await page.mouse.move(
        gripBox.x + gripBox.width / 2,
        gripBox.y + gripBox.height / 2 + ((box.y + box.height / 2 - (gripBox.y + gripBox.height / 2)) * step) / 6
      );
    }
    await expect(page.locator('[data-layer-row].is-drop-no')).toHaveCount(1);
    await page.mouse.up();
    expect(await rootChildIds(page)).toEqual([a]);
  });
});