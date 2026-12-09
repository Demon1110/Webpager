import { test } from '@playwright/test';

/**
 * 首屏 CSS 实测（浏览器口径）。
 *
 * `scripts/measure-css.mjs` 只回答「每份文件多大」；这份回答**「哪条规则首屏真的命中」**：
 * 进页面后遍历所有样式表，把 `@layer` / `@media` 里的规则摊平，用 `querySelector`
 * 判断选择器在当前 DOM 上是否命中，按分片累加「总字节 / 命中字节」。
 * 命中率低的分片才是懒加载候选（省字节且不闪），命中率高的砍了必闪。
 *
 * 这是个**测量**用例，不加断言：样式改了数字会变，那不是回归。
 * 结果以 `[css-e2e-json] …` 一行打印，`npm run measure:css` 会把它落成
 * `docs/metrics/first-screen-css.json`（本仓库没装 `@types/node`，测试里不直接写盘）。
 */

const MEASURE = () => {
  const encoder = new TextEncoder();
  const byteLen = (text: string) => encoder.encode(text).length;

  /** 去掉伪类/伪元素后尝试匹配；剥空（如 `:root`）视为命中 */
  const matchesAny = (selectorText: string): boolean => {
    for (const raw of selectorText.split(',')) {
      const stripped = raw.trim().replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, '');
      if (!stripped) return true;
      try {
        if (document.querySelector(stripped)) return true;
      } catch {
        /* 选择器浏览器不认（`::backdrop` 剥完可能为空），跳过 */
      }
    }
    return false;
  };

  const sourceOf = (sheet: CSSStyleSheet): string => {
    const node = sheet.ownerNode as HTMLElement | null;
    if (!node) return '(unknown)';
    const devId = node.getAttribute('data-vite-dev-id');
    // vite dev 的 id 是绝对路径（可能带 `?direct`），只取文件名便于和 style/*.css 对齐
    if (devId) return devId.split('?')[0].split(/[\\/]/).pop() ?? devId;
    if (node.hasAttribute('data-wp-base')) return 'runtime-base(preflight+theme)';
    if (node.hasAttribute('data-wp-inline')) return 'runtime-inline(per-node)';
    return '(inline-style)';
  };

  type Bucket = { source: string; total: number; matched: number; rules: number; matchedRules: number };
  const buckets = new Map<string, Bucket>();
  const bump = (source: string, total: number, hit: boolean) => {
    const bucket = buckets.get(source) ?? { source, total: 0, matched: 0, rules: 0, matchedRules: 0 };
    bucket.total += total;
    bucket.rules += 1;
    if (hit) {
      bucket.matched += total;
      bucket.matchedRules += 1;
    }
    buckets.set(source, bucket);
  };

  /**
   * 按 **`@layer` 归组**而不是按样式表归组：dev 下 Vite 把 12 个 `@import` 分片
   * 合成了一张 `editor.css`，只有层名还留着分片边界（`wp.rail` = `rail.css`）。
   */
  const walk = (rules: CSSRuleList, source: string, layer: string | null) => {
    for (const rule of Array.from(rules)) {
      const nested = (rule as CSSGroupingRule).cssRules;
      if (nested && nested.length) {
        const name = (rule as unknown as { name?: unknown }).name;
        const inner = typeof name === 'string' ? (layer ? `${layer}.${name}` : name) : layer;
        walk(nested, source, inner);
        continue;
      }
      const style = rule as CSSStyleRule;
      if (!style.selectorText) continue;
      const key = layer ? `@layer ${layer}` : source;
      bump(key, byteLen(style.cssText.replace(/\s+/g, ' ').trim()), matchesAny(style.selectorText));
    }
  };

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | null = null;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // 跨域表读不到，本项目的表都在同源
    }
    if (rules) walk(rules, sourceOf(sheet), null);
  }

  return [...buckets.values()].sort((a, b) => b.total - a.total);
};

test('首屏 CSS：哪个分片真能按需省下来（实测命中率）', async ({ page }) => {
  await page.goto('/');
  await page.waitForSelector('#wp-canvas');
  await page.waitForFunction(() => !!(window as any).__wpEditor?.nodeCount);

  const empty = await page.evaluate(MEASURE);

  // 再量一次「有内容 + 选中」的编辑态：这才是真实首屏的上限
  await page.evaluate(() => {
    const app = (window as any).__wpEditor;
    app.runCommand('element:insert', { tag: 'section' });
    app.runCommand('element:insert', { tag: 'p' });
  });
  await page.waitForSelector('#wp-canvas [data-wp-id]', { state: 'attached' });
  const editing = await page.evaluate(MEASURE);

  const pct = (row: { total: number; matched: number }) => (row.total ? ((row.matched / row.total) * 100).toFixed(1) : '0.0');
  console.log('\n[css-e2e] 空工程首屏（分片 / 命中率）');
  for (const row of empty) console.log(`  ${row.source.padEnd(32)} ${pct(row).padStart(5)}%  ${row.matched}/${row.total} B`);
  console.log('\n[css-e2e] 编辑态首屏（插了块 + 选中）');
  for (const row of editing) console.log(`  ${row.source.padEnd(32)} ${pct(row).padStart(5)}%  ${row.matched}/${row.total} B`);

  // 只有 `scripts/measure-css-browser.mjs` 需要这一行 JSON；平时跑 e2e 不必刷屏
  const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.WP_CSS_JSON) console.log(`[css-e2e-json] ${JSON.stringify({ generatedAt: new Date().toISOString(), empty, editing })}`);
});