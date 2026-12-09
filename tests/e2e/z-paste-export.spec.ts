import { expect, test, type Page } from '@playwright/test';

/**
 * 粘贴一段真实的第三方 HTML（Tailblocks 的 hero 段）再导出。
 *
 * 这条用例守的是三个「画布看着对、导出是另一套」的真问题（2026-12-09 一起修的）：
 * 1. `sm:text-4xl text-3xl` 同时写基础值与断点值：utilities.css 按类名排序，`sm:…` 排在
 *    `text-3xl` 前面，同特异性下后者赢，导出的 h1 停在 30px（画布 36px，看不出问题）。
 *    → 规则排序见 `tests/tailwind-order.test.ts`
 * 2. 表单控件不继承字体：base.css 只给 body 设了 font-family，导出的按钮回落成 Arial，
 *    文案宽度差 6px，父容器跟着窄。→ 见 `tests/tailwind-order.test.ts`
 * 3. 粘贴图自带 alt 被丢掉：本地化时资产落到「待确认」，导出被 E-ALT 拦住。
 *
 * 这里跑的是整条链路：粘贴 → 指纹 → 导出，既要零漂移，也要不误拦。
 */

const PASTED = `<section class="text-gray-600 body-font">
  <div class="container mx-auto flex px-5 py-24 md:flex-row flex-col items-center">
    <div class="lg:flex-grow md:w-1/2 lg:pr-24 md:pr-16 flex flex-col md:items-start md:text-left mb-16 md:mb-0 items-center text-center">
      <h1 class="title-font sm:text-4xl text-3xl mb-4 font-medium text-gray-900">Before they sold out
        <br class="hidden lg:inline-block">readymade gluten
      </h1>
      <p class="mb-8 leading-relaxed">Copper mug try-hard pitchfork pour-over freegan heirloom neutra air plant cold-pressed tacos poke beard tote bag.</p>
      <div class="flex justify-center">
        <button class="inline-flex text-white bg-indigo-500 border-0 py-2 px-6 focus:outline-none hover:bg-indigo-600 rounded text-lg">Button</button>
        <button class="ml-4 inline-flex text-gray-700 bg-gray-100 border-0 py-2 px-6 focus:outline-none hover:bg-gray-200 rounded text-lg">Button</button>
      </div>
    </div>
    <div class="lg:max-w-lg lg:w-full md:w-1/2 w-5/6">
      <img class="object-cover object-center rounded" alt="hero" src="https://dummyimage.com/720x600">
    </div>
  </div>
</section>`;

test.setTimeout(180_000);

async function boot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);
}

async function paste(page: Page): Promise<void> {
  await page.click('#wp-paste');
  await page.fill('#wp-paste-name', 'Tailblocks Hero');
  await page.fill('#wp-paste-html', PASTED);
  await page.click('#wp-paste-insert');
  await expect(page.locator('#wp-canvas section')).toHaveCount(1, { timeout: 10_000 });
  await page.waitForTimeout(1200);
}

test.describe('粘贴第三方片段 → 导出', () => {
  test('几何零漂移：断点字号与按钮宽度不再和导出差一套', async ({ page }) => {
    await boot(page);
    await paste(page);

    await page.click('#wp-fingerprint');
    const drawer = page.locator('.wp-drawer');
    await expect(drawer).toContainText('≤1px 占比', { timeout: 40_000 });
    const text = (await drawer.innerText()).replace(/\s+/g, ' ');
    expect(text).toContain('漂移 0');
  });

  test('导出不被 E-ALT 拦住：粘贴自带的 alt 被认下来', async ({ page }) => {
    await boot(page);
    await paste(page);

    const download = page.waitForEvent('download', { timeout: 120_000 });
    await page.click('#wp-export');
    const got = await download;
    expect(got.suggestedFilename()).toBe('site.zip');

    const drawers = await page.locator('.wp-drawer').allInnerTexts();
    const text = drawers.join(' ').replace(/\s+/g, ' ');
    expect(text).not.toContain('E-ALT');
    expect(text).not.toContain('E-GEOMETRY');

    // 资产 alt 应等于粘贴里的那句描述，而不是文件名占位
    const alt = await page.evaluate(() => Object.values((window as any).__wpEditor.currentProject().assets)[0] as any);
    expect(alt.alt).toBe('hero');
    expect(alt.altStatus).toBe('confirmed');
  });
});