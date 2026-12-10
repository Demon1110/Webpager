import { expect, test, type Page } from '@playwright/test';

/**
 * 几何指纹：真浏览器里量。jsdom 没有布局，这条只能在 e2e 验。
 *
 * 回归的是 2026-12-09 修的那个 bug：画布的工具类按 `data-wp-bp` 档位切换，
 * 指纹以前只改宽度不改档位，于是 375px 下画布仍是桌面三列、导出的 375px iframe
 * 已经叠成一列，偏差正好等于列宽（约 375px），把导出永久拦死。
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
}

async function insert(page: Page, fragmentId: string, times = 1): Promise<void> {
  await page.evaluate(
    ([id, count]) => {
      const app = (window as any).__wpEditor;
      for (let index = 0; index < count; index += 1) app.runCommand('fragment:insert', { fragmentId: id });
    },
    [fragmentId, times] as const
  );
}

test.describe('几何指纹', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('横向网格在 375 下不再误报约 375px 的偏差', async ({ page }) => {
    await insert(page, 'feature-cards');
    await insert(page, 'text-block');
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll('#wp-canvas [data-wp-id]').length))
      .toBeGreaterThan(6);

    // 指纹按钮在顶栏；点完等抽屉（测量是异步的，最多 4s/档）
    await page.click('#wp-fingerprint');
    const drawer = page.locator('.wp-drawer');
    await expect(drawer).toBeVisible({ timeout: 20_000 });
    await expect(drawer).toContainText('≤1px 占比', { timeout: 20_000 });

    const text = (await drawer.innerText()).replace(/\s+/g, ' ');
    // 关键断言：没有漂移项（修好之前是「漂移 94」这个量级）
    expect(text).toContain('漂移 0');
    // 也不该出现「偏差 374.8px」这类整列位移
    expect(text).not.toMatch(/偏差 3[0-9]{2}/);

    const ratio = Number(/(\d+)%/.exec(text)?.[1] ?? '0');
    expect(ratio).toBeGreaterThanOrEqual(90);
  });

  test('量完把画布宽度与断点档还原（不留在 1280/最后一档）', async ({ page }) => {
    await insert(page, 'text-block');
    const before = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLElement>('#wp-canvas')!;
      return { width: canvas.style.width, bp: canvas.dataset.wpBp ?? null };
    });

    await page.click('#wp-fingerprint');
    await expect(page.locator('.wp-drawer')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.wp-drawer')).toContainText('≤1px 占比', { timeout: 20_000 });

    const after = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLElement>('#wp-canvas')!;
      return { width: canvas.style.width, bp: canvas.dataset.wpBp ?? null };
    });
    expect(after).toEqual(before);
  });

  test('图在测量文档里真的能加载（无尺寸资产不再产生整块假偏差）', async ({ page }) => {
    // 2026-12-09 的回归：指纹 iframe 是 srcdoc，图还是 `assets/<文件>`，
    // 字节取不到 → 破图 + `height:auto` 塌成 0 → 整页缩小，最大假偏差 770px。
    await page.evaluate(async () => {
      const app = (window as any).__wpEditor;
      app.runCommand('fragment:insert', { fragmentId: 'hero-banner' });
      app.runCommand('fragment:insert', { fragmentId: 'feature-cards' });

      // 一张 900×700 的图，资产尺寸故意留 0（导入时拿不到尺寸的老资产就这样）
      const bitmap = document.createElement('canvas');
      bitmap.width = 900;
      bitmap.height = 700;
      const ctx = bitmap.getContext('2d')!;
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(0, 0, 900, 700);
      const blob: Blob = await new Promise((resolve) => bitmap.toBlob((item) => resolve(item!), 'image/png'));

      const project = app.currentProject();
      project.assets['a_probe'] = {
        id: 'a_probe',
        fileName: 'probe.png',
        mime: 'image/png',
        bytes: blob.size,
        width: 0,
        height: 0,
        alt: '探针图',
        createdAt: new Date().toISOString(),
        origin: 'local'
      };
      app.assetBytes.set('a_probe', new Uint8Array(await blob.arrayBuffer()));
      project.pages[0].root.children.push({
        kind: 'element',
        id: 'n_probeimg',
        tag: 'img',
        attrs: {},
        classList: ['w-full'],
        fragment: null,
        children: [],
        assetId: 'a_probe'
      });
      app.Project.load(project);
    });

    await page.click('#wp-fingerprint');
    const drawer = page.locator('.wp-drawer');
    await expect(drawer).toContainText('≤1px 占比', { timeout: 30_000 });
    const text = (await drawer.innerText()).replace(/\s+/g, ' ');
    expect(text).toContain('漂移 0');
    expect(text).not.toMatch(/偏差 [0-9]{3}/);
  });

  test('「样式」面板写的规则在测量文档里也生效（fixed 不再把整页顶偏）', async ({ page }) => {
    // 2026-12-10 的回归：测量文档只注入了 base / fragments / utilities 三份 CSS，
    // 页面级覆盖类（`inlineStyle` 落成的 `.wp-page .wp-n-<id>`）整条缺席 →
    // 画布按 fixed 脱离文档流，导出侧却按 static 排，后面每个节点都偏（实测单点 1212px）。
    await page.click('#wp-paste');
    await page.fill('#wp-paste-name', '定位探针');
    await page.fill('#wp-paste-html', '<section><p>固定定位探针</p><p>下面这段跟着错位</p></section>');
    await page.click('#wp-paste-insert');

    const p = page.locator('#wp-canvas p[data-wp-id]').last();
    await p.click();
    for (const [prop, value] of [
      ['position', 'fixed'],
      ['top', '100px'],
      ['right', '20px']
    ]) {
      await page.fill('#wp-css-prop', prop);
      await page.fill('#wp-css-value', value);
      await page.click('#wp-css-add');
    }

    await page.click('#wp-fingerprint');
    const drawer = page.locator('.wp-drawer');
    await expect(drawer).toContainText('≤1px 占比', { timeout: 30_000 });
    const text = (await drawer.innerText()).replace(/\s+/g, ' ');
    expect(text).toContain('漂移 0');
    expect(text).not.toMatch(/偏差 [0-9]{3}/);
  });

  test('测量文档里不跑用户的 customHead / customBody 脚本', async ({ page }) => {
    // 一次测量要开 4 个视口的 iframe、每个都塞一份完整导出文档，
    // 用户写的 `<script>alert(1)</script>` 就会弹 4 次。脚本还可能改写 DOM 让测量点错位，
    // 所以测量 iframe 必须是「不执行脚本」的沙箱。
    await insert(page, 'text-block');
    await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      const project = app.currentProject();
      const page0 = project.pages[0];
      page0.meta = {
        ...(page0.meta ?? {}),
        customHead: '<script>localStorage.setItem("wp-probe-head", "1")</script>',
        customBody: '<script>localStorage.setItem("wp-probe-body", "1")</script>'
      };
      app.Project.load(project);
    });

    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    await page.click('#wp-fingerprint');
    await expect(page.locator('.wp-drawer')).toContainText('≤1px 占比', { timeout: 30_000 });

    const probes = await page.evaluate(() => ({
      head: localStorage.getItem('wp-probe-head'),
      body: localStorage.getItem('wp-probe-body')
    }));
    expect(probes).toEqual({ head: null, body: null });
    expect(dialogs).toEqual([]);
  });
});