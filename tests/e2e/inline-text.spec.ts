import { expect, test, type Page } from '@playwright/test';

/**
 * 画布内双击改字：真浏览器验「双击进编辑 → 打字 → Enter 提交 / Esc 放弃 → 撤销能回」。
 * 这几步只有真布局与真键盘能证明（jsdom 里 contenteditable 不成立）。
 */

/** 用粘贴通道造内容：空元素没有盒高，双击命不中，也没法从检查器灌字 */
async function paste(page: Page, html: string): Promise<void> {
  await page.click('#wp-paste');
  await page.fill('#wp-paste-name', '就地改字');
  await page.fill('#wp-paste-html', html);
  await page.click('#wp-paste-insert');
}

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
  await paste(page, '<section><p>原始文案</p></section>');
  await expect(page.locator('#wp-canvas p')).toHaveCount(1);
}

function paragraph(page: Page) {
  return page.locator('#wp-canvas p[data-wp-id]').last();
}

test.describe('画布内就地改字', () => {
  test('双击进入、打字、Enter 提交', async ({ page }) => {
    await boot(page);
    const p = paragraph(page);
    await p.dblclick();
    await expect(p).toHaveAttribute('contenteditable', 'true');

    await page.keyboard.press('Control+A');
    await page.keyboard.type('新的文案');
    await page.keyboard.press('Enter');

    await expect(page.locator('#wp-canvas')).toContainText('新的文案');
    await expect(p).not.toHaveAttribute('contenteditable', 'true');
  });

  test('Esc 放弃这次输入，文字回到原样', async ({ page }) => {
    await boot(page);
    const p = paragraph(page);
    await p.dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('不要这句');
    await page.keyboard.press('Escape');

    await expect(page.locator('#wp-canvas')).toContainText('原始文案');
    await expect(page.locator('#wp-canvas')).not.toContainText('不要这句');
  });

  test('整次编辑只算一次撤销', async ({ page }) => {
    await boot(page);
    const p = paragraph(page);
    await p.dblclick();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('改完这一句');
    await page.keyboard.press('Enter');
    await expect(page.locator('#wp-canvas')).toContainText('改完这一句');

    // 撤销走快捷键（`history:undo` 只注册在 keymap 上，没有同名命令）
    await page.locator('.wp-stage').click({ position: { x: 6, y: 6 } });
    await page.keyboard.press('Control+z');
    await expect(page.locator('#wp-canvas')).toContainText('原始文案');
  });

  test('含 <br> 的结构不在画布上硬改，提示去右侧面板', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('#wp-canvas');
    await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
    await paste(page, '<section><h2>第一行<br>第二行</h2></section>');
    const h2 = page.locator('#wp-canvas h2[data-wp-id]').last();
    await expect(h2).toHaveCount(1);

    await h2.dblclick();
    await expect(page.locator('.wp-toast').last()).toContainText(/纯文字|面板/);
    await expect(h2).not.toHaveAttribute('contenteditable', 'true');
  });

  test('文字里插了图标，这段文字仍然能就地改，图标还在', async ({ page }) => {
    await page.route('https://api.iconify.design/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/collection')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ prefix: 'mdi', total: 1, uncategorized: ['home'] })
        });
        return;
      }
      const names = (url.searchParams.get('icons') ?? '').split(',').filter(Boolean);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          width: 24,
          height: 24,
          icons: Object.fromEntries(names.map((name) => [name, { body: '<path d="M0 0" />' }]))
        })
      });
    });

    await boot(page);
    await paste(page, '<section><h1>标题文字</h1></section>');
    const h1 = page.locator('#wp-canvas h1[data-wp-id]').last();
    await expect(h1).toHaveCount(1);

    // 选中这段标题，把图标插进它里面（svg 成为 h1 的子节点）
    await h1.click();
    await page.evaluate(() => (window as any).__wpEditor.runCommand('icons:insert', { id: 'mdi:home' }));
    await expect(h1.locator('svg')).toHaveCount(1);

    // 双击标题文字（不是双击图标本身）仍然进编辑态
    await h1.dblclick({ position: { x: 12, y: 12 } });
    await expect(h1).toHaveAttribute('contenteditable', 'true');
    // 图标在编辑期间是原子对象，光标进不去
    await expect(h1.locator('svg')).toHaveAttribute('contenteditable', 'false');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('改过的标题');
    await page.keyboard.press('Enter');

    await expect(page.locator('#wp-canvas h1')).toContainText('改过的标题');
    // 提交后图标还在，节点结构没被文本覆盖掉
    const info = await page.evaluate(() => {
      const app = (window as any).__wpEditor;
      const el = document.querySelector<HTMLElement>('#wp-canvas h1[data-wp-id]')!;
      const node = app.Nodes.get(el.dataset.wpId!);
      return {
        tags: (node.children ?? []).map((child: any) => (child.kind === 'text' ? `#${child.text}` : child.tag)),
        domSvgs: el.querySelectorAll('svg').length
      };
    });
    expect(info.domSvgs).toBe(1);
    expect(info.tags.filter((tag: string) => tag === 'svg')).toHaveLength(1);
  });

  test('双击图标不弹误导提示（图标单独躺着时什么都不做）', async ({ page }) => {
    await page.route('https://api.iconify.design/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/collection')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ prefix: 'mdi', total: 1, uncategorized: ['home'] })
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ width: 24, height: 24, icons: { home: { body: '<path d="M0 0" />' } } })
      });
    });

    await boot(page);
    await page.evaluate(() => (window as any).__wpEditor.runCommand('icons:insert', { id: 'mdi:home' }));
    const svg = page.locator('#wp-canvas svg').last();
    await expect(svg).toHaveCount(1);
    // 选区重绘会把这个 svg 换掉，Playwright 的 dblclick 会一直等元素稳定，直接派事件
    await svg.evaluate((el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 2, clientY: 2 })));
    await page.waitForTimeout(300);
    await expect(page.locator('.wp-toast')).toHaveCount(0);
  });
});

test.describe('空节点双击直接起字', () => {
  /** 插件是懒加载的，等它的面板出来再插节点（命令此时才注册） */
  async function bootEmpty(page: Page, tag: string): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('#wp-canvas');
    await page.waitForFunction(() => !!(window as any).__wpEditor?.runCommand);
    // 先等左栏出现「任意元素」这一格再切：切早了面板还没注册，切不动
    await page.waitForSelector('[data-panel-tab="elements"]');
    await page.evaluate(() => (window as any).__wpEditor.setActivePanel('elements'));
    await page.waitForSelector('[data-panel-custom="elements"]');
    await page.evaluate((t) => (window as any).__wpEditor.runCommand('elements:insert', { tag: t }), tag);
  }

  // p / h2 / span / button 这些插进来就是空节点，双击就该能写，而不是弹「不是纯文字」
  for (const tag of ['p', 'h2', 'button']) {
    test(`空 <${tag}> 双击进编辑，提交后长出文本子节点`, async ({ page }) => {
      await bootEmpty(page, tag);
      const el = page.locator(`#wp-canvas .wp-page > ${tag}[data-wp-empty]`).first();
      await expect(el, '空节点先有可点尺寸').toHaveCount(1);

      await el.dblclick();
      await expect(el).toHaveAttribute('contenteditable', 'true');
      await page.keyboard.type('工具栏');
      await page.keyboard.press('Enter');

      await expect(el).toContainText('工具栏');
      await expect(el).not.toHaveAttribute('contenteditable', 'true');
      // 有了文字，占位（`[data-wp-empty]:empty` 的虚线 + 最小高度）就该退场；模型里也确实多了一个文本子节点
      const box = await el.evaluate((node) => ({
        empty: node.matches(':empty'),
        minHeight: getComputedStyle(node).minHeight
      }));
      expect(box.empty, '节点不再是空节点').toBe(false);
      expect(box.minHeight, '占位最小高度应该失效').not.toBe('25.6px');
      const kids = await page.evaluate((t) => {
        const node = (window as any).__wpEditor.Nodes.get(
          document.querySelector<HTMLElement>(`#wp-canvas .wp-page > ${t}[data-wp-id]`)!.dataset.wpId!
        );
        return (node.children ?? []).map((child: any) => (child.kind === 'text' ? `#${child.text}` : child.tag));
      }, tag);
      expect(kids).toEqual(['#工具栏']);
    });
  }

  test('右侧面板里也能给空节点起字（textId 为空时提交新建）', async ({ page }) => {
    await bootEmpty(page, 'p');
    const area = page.locator('#wp-inspector [data-text-node]');
    await expect(area).toHaveCount(1);
    await area.fill('面板里写的');
    await area.blur();

    await expect(page.locator('#wp-canvas .wp-page > p')).toContainText('面板里写的');
  });

  test('只有图标的空标题：双击写字，文字接在图标后面', async ({ page }) => {
    await page.route('https://api.iconify.design/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/collection')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ prefix: 'mdi', total: 1, uncategorized: ['home'] })
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ width: 24, height: 24, icons: { home: { body: '<path d="M0 0" />' } } })
      });
    });

    await bootEmpty(page, 'h2');
    const h2 = page.locator('#wp-canvas .wp-page > h2[data-wp-id]').first();
    await h2.click();
    await page.evaluate(() => (window as any).__wpEditor.runCommand('icons:insert', { id: 'mdi:home' }));
    await expect(h2.locator('svg')).toHaveCount(1);

    await h2.dblclick({ position: { x: 60, y: 12 } });
    await expect(h2).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.type('首页');
    await page.keyboard.press('Enter');

    const kids = await page.evaluate(() => {
      const node = (window as any).__wpEditor.Nodes.get(
        document.querySelector<HTMLElement>('#wp-canvas .wp-page > h2[data-wp-id]')!.dataset.wpId!
      );
      return (node.children ?? []).map((child: any) => (child.kind === 'text' ? `#${child.text}` : child.tag));
    });
    expect(kids).toEqual(['svg', '#首页']);
    await expect(h2.locator('svg')).toHaveCount(1);
  });
});