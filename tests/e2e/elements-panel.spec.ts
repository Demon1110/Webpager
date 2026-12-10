import { expect, test, type Page } from '@playwright/test';

/**
 * 左栏「任意元素」插件：面板由插件渲染，点标签插入空节点，空节点在画布上有占位
 * （`data-wp-drop` + `[data-wp-drop]:empty` 的最小高度与提示），有内容后提示消失。
 */

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.runCommand);
  await page.evaluate(() => (window as any).__wpEditor.setActivePanel('elements'));
  await page.waitForSelector('[data-panel-custom="elements"]');
}

test('面板来自插件：点标签插入空节点，占位提示出现', async ({ page }) => {
  await boot(page);
  const pane = page.locator('[data-panel-custom="elements"]');
  await expect(pane.locator('[data-element="section"]')).toBeVisible();

  await pane.locator('[data-element="section"]').click();
  await expect.poll(() => page.locator('#wp-canvas .wp-page > section[data-wp-id]').count()).toBe(1);

  // 空节点：挂 data-wp-drop，且命中 :empty 的占位样式（高度大于 0）
  const box = page.locator('#wp-canvas .wp-page > section[data-wp-drop]').first();
  await expect(box).toHaveCount(1);
  const height = await box.evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(24);
  const placeholder = await box.evaluate((el) => getComputedStyle(el, '::before').content);
  expect(placeholder).toContain('拖内容到这里');
});

test('空节点里有内容后占位消失', async ({ page }) => {
  await boot(page);
  await page.locator('[data-panel-custom="elements"] [data-element="div"]').first().click();
  const box = page.locator('#wp-canvas .wp-page > div[data-wp-drop]').first();
  await expect(box).toHaveCount(1);

  // 用命令往里塞一个段落：有子节点后 :empty 不再命中
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    const id = document.querySelector<HTMLElement>('#wp-canvas .wp-page > div[data-wp-drop]')!.dataset.wpId!;
    app.Selection.set(id);
    app.runCommand('element:insert', { tag: 'p', containerId: id });
  });
  await expect.poll(() =>
    page.locator('#wp-canvas .wp-page > div[data-wp-drop] > p').count()
  ).toBe(1);
  const content = await box.evaluate((el) => getComputedStyle(el, '::before').content);
  expect(content === 'none' || content === 'normal' || !content.includes('拖内容到这里')).toBe(true);
});

test('非法标签名被拦下，不产生节点', async ({ page }) => {
  await boot(page);
  const pane = page.locator('[data-panel-custom="elements"]');
  await pane.locator('[data-element-input]').fill('2 bad tag');
  await pane.locator('[data-element-insert]').click();
  await expect.poll(() => page.locator('#wp-canvas .wp-page > [data-wp-id]').count()).toBe(0);
});

test('每个标签插进去都有可点的尺寸，且点得到（不再 0×0）', async ({ page }) => {
  await boot(page);
  const tags = await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    const pane = document.querySelector('[data-panel-custom="elements"]')!;
    const ids = [...pane.querySelectorAll<HTMLElement>('[data-element]')].map((el) => el.dataset.element!);
    const result: Array<{ tag: string; w: number; h: number; marker: string }> = [];
    for (const tag of ids) {
      app.runCommand('elements:insert', { tag });
      const el = document.querySelector<HTMLElement>(`#wp-canvas .wp-page > ${tag}[data-wp-id]`);
      if (!el) {
        result.push({ tag, w: -1, h: -1, marker: 'missing' });
        continue;
      }
      const box = el.getBoundingClientRect();
      const marker = el.hasAttribute('data-wp-drop') ? 'drop' : el.hasAttribute('data-wp-empty') ? 'empty' : 'none';
      result.push({ tag, w: Math.round(box.width), h: Math.round(box.height), marker });
      app.Nodes.remove(el.dataset.wpId!);
    }
    return result;
  });

  // input 这类本来就有固有尺寸的可以没有占位标记，但必须有实际大小；其余都要有标记
  const SIZED = new Set(['input']);
  for (const item of tags) {
    if (!SIZED.has(item.tag)) expect(item.marker, `${item.tag} 应该有占位标记`).not.toBe('none');
    expect(item.h, `${item.tag} 高度为 0`).toBeGreaterThan(8);
    expect(item.w, `${item.tag} 宽度为 0`).toBeGreaterThan(8);
  }
});

test('空 <p> 也能点中并选中', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => (window as any).__wpEditor.runCommand('elements:insert', { tag: 'p' }));
  const p = page.locator('#wp-canvas .wp-page > p[data-wp-empty]');
  await expect(p).toHaveCount(1);
  await p.click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__wpEditor.Selection.get()))
    .not.toBeNull();
});