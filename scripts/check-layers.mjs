/**
 * CSS 分层守卫（构建期）。
 *
 * 2026-12-09 把 `editor.css` 拆成 12 个 `@layer` 分片后，「谁压谁」不再靠 import 顺序，
 * 靠的是 `editor.css` 顶部那一行 `@layer …;` 顺序语句。这行一旦有人改动或漏写，
 * 级联关系会悄悄变——而且不会有任何测试变红。所以在这里钉住三件事：
 *
 * 1. 每个分片体内只允许出现「一个 @layer 块」，且层名必须等于 `wp.<文件名>`；
 *    不允许有游离在层外的规则（游离规则会插到所有层之上，等于偷偷给某个分片提权），
 *    也不允许分片自己再写一遍层顺序语句（只有 editor.css 声明一次）；
 * 2. editor.css 自己不能有规则（它只是索引）；
 * 3. editor.css 的 @import 列表必须覆盖全部层且顺序与 CANON 一致
 *    （顺序错了不炸，但会让「层顺序 = 拆分前文档顺序」这个前提失效）。
 *
 * 规则 3 同时是构建的清单来源：`build-lib.mjs` 按 editor.css 的 @import 顺序拼产物，
 * 不维护第二份文件列表。
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stylesDir = path.join(projectRoot, 'src/editor/styles');

/** 层顺序 = 2026-12-09 拆分前的文档顺序。新增层只能追加在末尾，插队等于改级联。 */
export const CANON = [
  /**
   * preflight 没有分片文件：它由 `styles/base.ts` 在运行时生成（主题会变），
   * 注入时自己包一层 `@layer wp.preflight`。放在最前是因为它是「归零」，
   * 任何编辑器规则都该压过它——拆分前靠「注入在 head 最前面 + 元素选择器低特异性」，
   * 现在靠层，两层保险都还在。
   */
  'wp.preflight',
  'wp.tokens',
  'wp.base',
  'wp.rail',
  'wp.modal',
  'wp.canvas',
  'wp.inspector',
  'wp.drawer',
  'wp.floatbar',
  'wp.style-panel',
  'wp.feedback',
  'wp.pages',
  'wp.mode'
];

const STATEMENT = `@layer ${CANON.join(', ')};`;

const read = (name) => readFileSync(path.join(stylesDir, name), 'utf8');
const problems = [];

/** 去掉注释（保留换行，行号还对得上） */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''));
}

/**
 * 把最外层的 `@layer name { … }` 块剥出来，返回 `{ layer, body, rest }`。
 * 只处理第一个块：一个分片只该有一个。
 */
function peelLayerBlock(css) {
  const match = /@layer\s+([\w.-]+)\s*\{/.exec(css);
  if (!match) return null;
  const start = match.index;
  let depth = 0;
  let end = -1;
  for (let i = match.index + match[0].length - 1; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;
  return {
    layer: match[1],
    body: css.slice(match.index + match[0].length, end),
    rest: css.slice(0, start) + css.slice(end + 1)
  };
}

/** 剩下的部分只允许：空行、层顺序语句、@import —— 其它都算「游离在层外的规则」 */
function residualRules(rest) {
  return stripComments(rest)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^@layer\s+[\w.,\s-]+;$/.test(line) && !/^@import\s+/.test(line));
}

// 1 + 2：每个分片
const parts = readdirSync(stylesDir)
  .filter((name) => name.endsWith('.css') && name !== 'editor.css' && name !== 'host.css' && name !== 'scrollbars.css')
  .sort();

for (const file of parts) {
  const css = stripComments(read(file));
  if (/^@layer\s+[\w.,\s-]+;$/m.test(css)) {
    problems.push(`${file}: 不要重复层顺序语句（只有 editor.css 声明一次，产物由 build-lib 补）`);
    continue;
  }
  const peeled = peelLayerBlock(css);
  if (!peeled) {
    problems.push(`${file}: 没有 \`@layer <名字> { … }\` 块`);
    continue;
  }
  if (!CANON.includes(peeled.layer)) {
    problems.push(`${file}: 用了未登记的层 \`${peeled.layer}\``);
  }
  if (peeled.layer !== `wp.${file.replace(/\.css$/, '')}`) {
    problems.push(`${file}: 层名与文件名不一致（应为 \`wp.${file.replace(/\.css$/, '')}\` 层）`);
  }
  const loose = residualRules(peeled.rest);
  if (loose.length) {
    problems.push(`${file}: 有 ${loose.length} 行规则游离在层外（首个：${loose[0].slice(0, 40)}）`);
  }
  if (/@layer\s+[\w.-]+\s*\{[\s\S]*@layer/.test(css)) {
    problems.push(`${file}: 出现嵌套 @layer，一个分片只该有一层`);
  }
}

/** 有分片文件的层（preflight 是运行时注入的，没有对应文件） */
const FILE_LAYERS = CANON.filter((layer) => layer !== 'wp.preflight');

// 3：索引
const indexCss = stripComments(read('editor.css'));
if (!indexCss.includes(STATEMENT)) problems.push('editor.css: 缺少层顺序语句');
const imports = [...indexCss.matchAll(/@import\s+'\.\/([\w.-]+\.css)';/g)].map((m) => m[1]);
const expected = FILE_LAYERS.map((layer) => `${layer.replace(/^wp\./, '')}.css`);
if (imports.join('|') !== expected.join('|')) {
  problems.push(`editor.css 的 @import 顺序不对：\n    实际 ${imports.join(', ')}\n    应为 ${expected.join(', ')}`);
}
for (const file of imports) {
  if (!parts.includes(file)) problems.push(`editor.css 引了不存在的分片 ${file}`);
}
const indexLoose = residualRules(indexCss.replace(/@import[^\n]*\n/g, ''));
if (indexLoose.length) problems.push(`editor.css: 索引文件里不该有规则（${indexLoose[0].slice(0, 40)}）`);

if (problems.length) {
  console.error('[layers] 分层检查失败：');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`[layers] 通过：${parts.length} 个分片，${CANON.length} 层，顺序与索引一致`);
export { STATEMENT };
