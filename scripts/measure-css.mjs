/**
 * 首屏 CSS 体积实测（静态口径）。
 *
 * 回答一个问题：**按需引入到底能省多少字节**。
 * 数据源是 `dist-lib/style/*.css`（真实产物，已带层顺序语句）与 `dist-lib/webpager.css`，
 * 三种口径全给：原始 / gzip / brotli——只看 raw 会严重高估 CSS 的成本。
 *
 * 用法：`npm run build:lib` 之后 `node scripts/measure-css.mjs`。
 * 要「哪条规则首屏真的用到了」，看 `tests/e2e/css-budget.spec.ts`（浏览器内实测）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-lib');
const styleDir = path.join(outDir, 'style');

const bytes = (file) => readFileSync(file);
const gz = (buf) => gzipSync(buf, { level: 9 }).length;
const br = (buf) => brotliCompressSync(buf).length;
const fmt = (n) => `${(n / 1024).toFixed(1)} KB`;

const parts = readdirSync(styleDir)
  .filter((name) => name.endsWith('.css'))
  .sort();

const rows = parts.map((name) => {
  const buf = bytes(path.join(styleDir, name));
  return { name, raw: buf.length, gzip: gz(buf), brotli: br(buf) };
});
const total = rows.reduce((acc, row) => ({ raw: acc.raw + row.raw, gzip: acc.gzip + row.gzip, brotli: acc.brotli + row.brotli }), {
  raw: 0,
  gzip: 0,
  brotli: 0
});

const bundle = bytes(path.join(outDir, 'webpager.css'));
const bundleSize = { raw: bundle.length, gzip: gz(bundle), brotli: br(bundle) };

// 分片按体积降序，先看该砍谁
const bySize = [...rows].sort((a, b) => b.gzip - a.gzip);

console.log(`[css] 全量 webpager.css  ${fmt(bundleSize.raw)} / gzip ${fmt(bundleSize.gzip)} / br ${fmt(bundleSize.brotli)}`);
console.log(`[css] 分片合计 ${rows.length} 份  ${fmt(total.raw)} / gzip ${fmt(total.gzip)}（分片各自带一次层顺序语句，故略大于整包）`);
console.log('');
console.log('分片（按 gzip 降序）');
for (const row of bySize) {
  const share = ((row.gzip / total.gzip) * 100).toFixed(1);
  console.log(`  ${row.name.padEnd(18)} raw ${fmt(row.raw).padStart(8)}  gzip ${fmt(row.gzip).padStart(8)}  br ${fmt(row.brotli).padStart(8)}  ${share.padStart(5)}%`);
}

/**
 * 组合口径：宿主常见的最小可用集。
 * `tokens` 必须在内——分片之间只共享「层」不共享变量，缺了它 `var(--wp-*)` 全落空。
 */
const pick = (names) => {
  let raw = 0;
  let gzip = 0;
  let brotli = 0;
  for (const name of names) {
    const file = path.join(styleDir, name);
    if (!statSync(file, { throwIfNoEntry: false })) throw new Error(`缺少分片 ${name}，先跑 npm run build:lib`);
    const buf = bytes(file);
    raw += buf.length;
    gzip += gz(buf);
    brotli += br(buf);
  }
  return { raw, gzip, brotli };
};

const sets = [
  { label: 'A 全量（webpager.css）', size: bundleSize },
  { label: 'B 最小编辑（tokens+base+canvas）', size: pick(['tokens.css', 'base.css', 'canvas.css']) },
  { label: 'C 编辑态外壳（B+rail+inspector+feedback）', size: pick(['tokens.css', 'base.css', 'canvas.css', 'rail.css', 'inspector.css', 'feedback.css']) },
  { label: 'D 阅读/只读态（tokens+base+canvas+mode）', size: pick(['tokens.css', 'base.css', 'canvas.css', 'mode.css']) }
];

console.log('');
console.log('组合对比（对 A 全量的 gzip 占比）');
for (const set of sets) {
  const pct = ((set.size.gzip / bundleSize.gzip) * 100).toFixed(1);
  const saved = bundleSize.gzip - set.size.gzip;
  const tail = set.label.startsWith('A') ? '' : `  省 ${fmt(saved)}（-${(100 - Number(pct)).toFixed(1)}%）`;
  console.log(`  ${set.label.padEnd(40)} gzip ${fmt(set.size.gzip).padStart(8)}  ${pct.padStart(5)}%${tail}`);
}

/**
 * 懒加载候选：剩下这些分片只在用户打开对应界面时才需要，
 * 值不值得再拆一层，取决于它们占 A 的比重（本脚本不替你决定，只给数）。
 */
const lazy = ['modal.css', 'drawer.css', 'floatbar.css', 'style-panel.css', 'pages.css'];
const lazySize = pick(lazy);
console.log('');
console.log(`[css] 弹层类分片（${lazy.join(' / ')}）合计 gzip ${fmt(lazySize.gzip)}，占全量 ${((lazySize.gzip / bundleSize.gzip) * 100).toFixed(1)}%`);
console.log('[css] 提示：这些是「首屏用不到但一次点击就要」的字节，做懒加载会引入一次可见的样式闪动，权衡见 docs/arch 的 ADR-014。');