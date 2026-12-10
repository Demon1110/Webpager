import { expect, test, type Page } from '@playwright/test';

/**
 * 真浏览器里的编辑器冒烟。
 * 入口是 `index.html` + `src/main.ts`，它会把实例挂到 `window.__wpEditor` 方便断言。
 */

type Probe = {
  nodeCount: number;
  pageId: string;
  selection: string | null;
};

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  // 新工程只有一个空根：等外壳挂出来，再用内置命令塞两个块，
  // 后面才有「可拖 / 可选 / 可改」的对象（空白画布上什么断言都做不了）
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    app.runCommand('element:insert', { tag: 'section' });
    app.runCommand('element:insert', { tag: 'p' });
  });
  // 只要挂上就行：页面根 `.wp-page` 自身可能量不到高度（可见性交给各用例自己判）
  await page.waitForSelector('#wp-canvas [data-wp-id]', { state: 'attached' });
}

async function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const app = (window as any).__wpEditor;
    return {
      nodeCount: app.nodeCount(),
      pageId: app.getState().pageId,
      selection: app.getSelectionId()
    };
  });
}

/** 拖动：Pointer 事件必须是真实输入，`dispatchEvent` 合成的事件拿不到布局 */
async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  // 分几步走：dragController 有 4px 阈值，一步跨到位中间状态会被跳过
  for (let step = 1; step <= 6; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / 6, from.y + ((to.y - from.y) * step) / 6);
  }
  await page.mouse.up();
}

test.describe('布局与画布', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('三栏都真实铺开了（jsdom 里量不到宽度）', async ({ page }) => {
    const railBox = await page.locator('.wp-rail').boundingBox();
    const canvasBox = await page.locator('#wp-canvas').boundingBox();
    const inspectorBox = await page.locator('.wp-inspector').boundingBox();

    expect(railBox!.width).toBeGreaterThan(120);
    expect(canvasBox!.width).toBeGreaterThan(400);
    expect(inspectorBox!.width).toBeGreaterThan(120);
    // 三栏横向不重叠：左栏在画布左边，检查器在画布右边
    expect(railBox!.x + railBox!.width).toBeLessThanOrEqual(canvasBox!.x + 1);
    expect(inspectorBox!.x).toBeGreaterThanOrEqual(canvasBox!.x + canvasBox!.width - 1);
  });

  test('拖分栏线改变 --wp-rail-w（Pointer 事件链路）', async ({ page }) => {
    const before = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.wp-app')!).getPropertyValue('--wp-rail-w').trim()
    );
    const handle = await page.locator('#wp-split-rail').boundingBox();
    const start = { x: handle!.x + handle!.width / 2, y: handle!.y + handle!.height / 2 };
    await dragTo(page, start, { x: start.x + 90, y: start.y });

    const after = await page.evaluate(() =>
      getComputedStyle(document.querySelector('.wp-app')!).getPropertyValue('--wp-rail-w').trim()
    );
    expect(after).not.toBe(before);
    expect(parseFloat(after)).toBeGreaterThan(parseFloat(before));
  });

  test('从片段库拖到画布会新增节点（落点用 elementFromPoint 判定）', async ({ page }) => {
    const before = await probe(page);
    const card = page.locator('#wp-frag-list [data-fragment]').first();
    // 片段卡在左栏里可能要滚动才进视口：鼠标坐标必须在视口内才有事件
    await card.scrollIntoViewIfNeeded();
    const cardBox = (await card.boundingBox())!;
    const canvasBox = (await page.locator('#wp-canvas').boundingBox())!;

    await dragTo(
      page,
      { x: cardBox.x + cardBox.width / 2, y: cardBox.y + cardBox.height / 2 },
      // 画布下沿：走「追加到页面根末尾」那条分支
      { x: canvasBox.x + canvasBox.width / 2, y: canvasBox.y + canvasBox.height - 24 }
    );

    await expect.poll(async () => (await probe(page)).nodeCount).toBeGreaterThan(before.nodeCount);
    // 拖完不留残骸：ghost / 插入线都挂在 portal 上，必须回收
    await expect(page.locator('.wp-portal .wp-drag-ghost')).toHaveCount(0);
    await expect(page.locator('.wp-portal .wp-drop-line, .wp-portal .wp-insert-line')).toHaveCount(0);
  });
});

test.describe('只读模式', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('切只读后状态、光标与拦截都生效', async ({ page }) => {
    await page.evaluate(() => (window as any).__wpEditor.mode.set('readonly'));

    const root = page.locator('.wp-app');
    await expect(root).toHaveAttribute('data-wp-mode', 'readonly');
    // 只读语义走 status 活区（aria-readonly 挂在 div 上是非法属性）
    await expect(root.locator('.wp-css-announcer')).toContainText('只能查看');
    await expect(page.locator('#wp-canvas')).toHaveAttribute('data-wp-mode', 'readonly');
    await expect(page.locator('.wp-stage')).toHaveAttribute('data-wp-mode-label', '只读');

    // 视觉反馈：节点不再是「可点」光标，片段卡点了也没反应
    const cursor = await page.locator('#wp-canvas [data-wp-id]').first().evaluate((el) => getComputedStyle(el).cursor);
    expect(cursor).toBe('default');
    const fragEvents = await page
      .locator('#wp-frag-list [data-fragment]')
      .first()
      .evaluate((el) => getComputedStyle(el).pointerEvents);
    expect(fragEvents).toBe('none');

    // 写不进去：拖一次片段，节点数必须不变
    const before = await probe(page);
    const readonlyCard = page.locator('#wp-frag-list [data-fragment]').first();
    await readonlyCard.scrollIntoViewIfNeeded();
    const cardBox = (await readonlyCard.boundingBox())!;
    const canvasBox = (await page.locator('#wp-canvas').boundingBox())!;
    await dragTo(
      page,
      { x: cardBox.x + cardBox.width / 2, y: cardBox.y + cardBox.height / 2 },
      { x: canvasBox.x + canvasBox.width / 2, y: canvasBox.y + canvasBox.height - 24 }
    );
    expect((await probe(page)).nodeCount).toBe(before.nodeCount);
  });

  test('退回 edit 后恢复可写，角标收起', async ({ page }) => {
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      app.mode.set('readonly');
      app.mode.set('edit');
    });
    await expect(page.locator('.wp-app')).not.toHaveAttribute('aria-readonly', 'true');
    await expect(page.locator('#wp-canvas')).toHaveAttribute('data-wp-mode', 'edit');
  });
});

test.describe('渲染与销毁', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('只改一个属性走增量更新，节点对象不换', async ({ page }) => {
    const id = await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      // 取页面根的第一个真实子节点：`.wp-page` 本身是画布生成的包装层
      const target = document.querySelector<HTMLElement>('#wp-canvas .wp-page > [data-wp-id]')!;
      const nodeId = target.dataset.wpId!;
      // 打标记：整块重绘会换掉元素对象，标记就没了
      (target as any).__wpProbe = 'kept';
      app.Traits.set(nodeId, 'title', '增量探针');
      return nodeId;
    });

    // 提交有 60ms 合并窗口，渲染是异步的，等它落下去
    await expect
      .poll(() =>
        page.evaluate(
          (nodeId) => document.querySelector(`#wp-canvas [data-wp-id="${nodeId}"]`)?.getAttribute('title') ?? null,
          id
        )
      )
      .toBe('增量探针');

    const check = await page.evaluate((nodeId) => {
      const el = document.querySelector<HTMLElement>(`#wp-canvas [data-wp-id="${nodeId}"]`)!;
      return { marked: (el as any).__wpProbe === 'kept', connected: el.isConnected };
    }, id);
    // 同一个元素对象还在：说明走的是节点级 patch，不是整块重绘
    expect(check.marked).toBe(true);
    expect(check.connected).toBe(true);
  });

  test('销毁后宿主容器不留任何编辑器痕迹', async ({ page }) => {
    await page.evaluate(() => (window as any).__wpEditor.destroy());

    const host = page.locator('#wp-app');
    await expect(host).not.toHaveClass(/wp-app/);
    await expect(host).not.toHaveAttribute('data-wp-mode', /.+/);
    await expect(host).not.toHaveAttribute('aria-readonly', /.+/);
    await expect(page.locator('#wp-canvas')).toHaveCount(0);
    // 浮层宿主整个摘掉，不该留在 body 上
    expect(await page.locator('.wp-portal').count()).toBe(0);
  });
});

test.describe('画布的定位包含块', () => {
  test('position: fixed 的元素相对画布定位，不会飞到整页右上角', async ({ page }) => {
    await boot(page);

    // 先造一块有盒子、点得中的内容（空 section 量不到高度，选不中）
    await page.click('#wp-paste');
    await page.fill('#wp-paste-name', '定位探针');
    await page.fill('#wp-paste-html', '<section><p>固定定位探针</p></section>');
    await page.click('#wp-paste-insert');

    // 用右侧「样式」面板的自定义属性入口设 fixed（和用户实际走的是同一条写入路径）
    const target = page.locator('#wp-canvas p[data-wp-id]').last();
    await target.click();
    const id = (await target.getAttribute('data-wp-id'))!;
    for (const [prop, value] of [
      ['position', 'fixed'],
      ['top', '100px'],
      ['right', '20px'],
      ['width', '40px'],
      ['height', '40px']
    ]) {
      await page.fill('#wp-css-prop', prop);
      await page.fill('#wp-css-value', value);
      await page.click('#wp-css-add');
    }
    await expect
      .poll(() => page.evaluate((nodeId) => {
        const el = document.querySelector<HTMLElement>(`#wp-canvas [data-wp-id="${nodeId}"]`);
        return el ? getComputedStyle(el).position : 'missing';
      }, id))
      .toBe('fixed');

    const geo = await page.evaluate((nodeId) => {
      const canvas = document.querySelector<HTMLElement>('#wp-canvas')!;
      const el = document.querySelector<HTMLElement>(`#wp-canvas [data-wp-id="${nodeId}"]`)!;
      const c = canvas.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        canvasTop: c.top,
        canvasRight: c.right,
        top: r.top,
        right: r.right,
        windowWidth: window.innerWidth
      };
    }, id);

    // 贴的是画布的右上角（画布内 100px / 20px），不是浏览器窗口的右上角
    expect(Math.abs(geo.top - (geo.canvasTop + 100))).toBeLessThan(2);
    expect(Math.abs(geo.right - (geo.canvasRight - 20))).toBeLessThan(2);
    expect(geo.right).toBeLessThan(geo.windowWidth - 100);
  });
});