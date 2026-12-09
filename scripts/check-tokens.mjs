/**
 * 设计令牌一致性检查（构建期）。
 *
 * 为什么不是 vitest 用例：本仓库的 vitest 配置没有开启 CSS 处理，
 * `import './x.css?raw'` 拿到的内容是空字符串，测试里读不到 CSS 正文。
 * 这些规则又必须在**发布前**守住，所以放在 Node 脚本里，由 `build:lib` 第一步调用。
 *
 * 校验两件事：
 * 1. `src/editor/styles/tokens.css` 的变量名集合 === `src/lib/theme.ts` 中 TOKENS 的 name 集合
 * 2. 每个令牌的默认值两边一致
 * 3. editor.css 通过 `@import` 引令牌，且自己不再定义 `--wp-*`（避免两处定义打架）
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stylesDir = path.join(projectRoot, 'src/editor/styles');

const tokensCss = readFileSync(path.join(stylesDir, 'tokens.css'), 'utf8');
const editorCss = readFileSync(path.join(stylesDir, 'editor.css'), 'utf8');
const themeTs = readFileSync(path.join(projectRoot, 'src/lib/theme.ts'), 'utf8');

/**
 * 2026-12-09 起 `editor.css` 只是 `@import` 索引，规则散在 11 个 `@layer` 分片里，
 * 「令牌只能写在 tokens.css」这条要对全部分片生效，不能只看索引文件。
 * host.css 是 demo 的宿主样式、scrollbars.css 有自己的 `--wp-scroll-*`，都不在此列。
 */
const partFiles = readdirSync(stylesDir)
  .filter((name) => name.endsWith('.css') && !['tokens.css', 'host.css', 'scrollbars.css', 'editor.css'].includes(name))
  .sort();
const partCss = new Map(partFiles.map((name) => [name, readFileSync(path.join(stylesDir, name), 'utf8')]));

/** 从 tokens.css 里取 `--wp-x: value;`（锚定行首，跳过文件头注释里的示例） */
const cssTokens = new Map();
for (const match of tokensCss.matchAll(/^\s*(--wp-[a-z0-9-]+):\s*([^;]+);/gm)) {
  cssTokens.set(match[1], match[2].trim());
}

/** 从 theme.ts 的 TOKENS 表里取 name/value（值可能是单引号或双引号，可能跨行） */
const tsTokens = new Map();
const entryRe = /name:\s*'([^']+)',\s*value:\s*('([^']*)'|"([^"]*)"),/gs;
for (const match of themeTs.matchAll(entryRe)) {
  tsTokens.set(match[1], (match[3] ?? match[4] ?? '').replace(/\s+/g, ' ').trim());
}

const problems = [];

for (const [name, value] of tsTokens) {
  if (!cssTokens.has(name)) problems.push(`${name} 在 theme.ts 中登记，但 tokens.css 没有定义`);
  else if (cssTokens.get(name).replace(/\s+/g, ' ') !== value) {
    problems.push(`${name} 默认值不一致：css="${cssTokens.get(name)}" ts="${value}"`);
  }
}
for (const name of cssTokens.keys()) {
  if (!tsTokens.has(name)) problems.push(`${name} 在 tokens.css 中定义，但 theme.ts 的 TOKENS 没登记`);
}

if (!/^\s*@import\s+'\.\/tokens\.css';/m.test(editorCss)) {
  problems.push("editor.css 顶部缺少 `@import './tokens.css';`");
}

/**
 * 分片里允许在 `@media` 里做响应式覆盖（窄屏把三栏压窄），
 * 除此之外不允许出现第二处令牌定义——两处默认值迟早会不一致。
 */
const loose = [];
for (const [file, css] of partCss) {
  let depth = 0;
  let inMedia = false;
  for (const line of css.split('\n')) {
    const trimmed = line.trim();
    if (/^@media\b/.test(trimmed)) {
      depth = 0;
      inMedia = true;
    }
    if (inMedia) {
      depth += (trimmed.match(/\{/g) ?? []).length;
      depth -= (trimmed.match(/\}/g) ?? []).length;
      if (depth <= 0 && trimmed.endsWith('}')) inMedia = false;
      continue;
    }
    if (/^--wp-[a-z0-9-]+:/.test(trimmed)) loose.push(`${file}:${trimmed.split(':')[0]}`);
  }
}
if (loose.length) {
  problems.push(`分片在 @media 之外定义了令牌：${loose.join(', ')}（令牌只该写在 tokens.css）`);
}

if (problems.length) {
  console.error('[tokens] 一致性检查失败：');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`[tokens] 一致：${cssTokens.size} 个令牌（css ↔ theme.ts）`);