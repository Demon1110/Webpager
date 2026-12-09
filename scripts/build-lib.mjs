/**
 * lib 构建流水线：JS（es + umd）→ 类型声明 → 独立 CSS。
 *
 * 为什么不用 `vite-plugin-dts`：项目零运行时依赖、也不想为了一个插件引入额外构建期依赖。
 * `tsc --emitDeclarationOnly` 已经够用，且和 `npm run typecheck` 共用同一份编译配置。
 *
 * 产物（dist-lib/）：
 *   webpager.js            ES module
 *   webpager.umd.cjs       UMD（全局 Webpager）
 *   webpager.css           供 <link> / 打包器显式 import
 *   types/…                .d.ts
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(root, '..');
const outDir = path.join(projectRoot, 'dist-lib');
// 直接调 node_modules 里的入口，绕开 Windows 上 `npx.cmd` 的 EINVAL
const nodeBin = process.execPath;
const viteBin = path.join(projectRoot, 'node_modules/vite/bin/vite.js');
const tscBin = path.join(projectRoot, 'node_modules/typescript/bin/tsc');

function run(args) {
  execFileSync(nodeBin, args, { cwd: projectRoot, stdio: 'inherit' });
}

function kb(file) {
  if (!existsSync(file)) return '—';
  return `${(statSync(file).size / 1024).toFixed(1)} KB`;
}

console.log('[lib] 1/7 打包内核 JS');
run([viteBin, 'build', '-c', 'vite.lib.config.ts']);

console.log('[lib] 2/7 打包框架适配层 + 英文语言包');
run([viteBin, 'build', '-c', 'vite.adapters.config.ts']);

console.log('[lib] 3/7 打包协作子入口 webpager/collab');
run([viteBin, 'build', '-c', 'vite.collab.config.ts']);

console.log('[lib] 4/7 打包 AI 子入口 webpager/ai');
run([viteBin, 'build', '-c', 'vite.ai.config.ts']);

console.log('[lib] 5/7 打包插件集合子入口 webpager/plugins');
run([viteBin, 'build', '-c', 'vite.plugins.config.ts']);

console.log('[lib] 6/7 生成类型声明');
run([tscBin, '-p', 'tsconfig.lib.json']);

console.log('[lib] 7/7 汇总 CSS');
/**
 * `editor.css` 现在只是 `@import` 索引（2026-12-09 分层重构），所以这里按它的
 * @import 顺序拼产物——**不再维护第二份文件清单**，加一层只改索引和 check-layers 的 CANON。
 *
 * 产出两份东西：
 * - `webpager.css`：一整份，层顺序语句只留一行，给 `import '@demon1110/webpager/style.css'` 用；
 * - `style/<分片>.css`：按需引入用，每个文件自带层顺序语句，引入顺序不影响级联。
 *   注意分片之间只共享「层」，不共享变量——只想引一块时记得连 `tokens.css` 一起引，
 *   否则 `var(--wp-*)` 全部落空（浏览器不会报错，界面会变成裸样式）。
 */
const readCss = (name) => readFileSync(path.join(projectRoot, 'src/editor/styles', name), 'utf8');
const indexCss = readCss('editor.css');
const statements = indexCss.match(/^@layer\s+[\w.,\s-]+;$/m);
if (!statements) throw new Error('editor.css 缺少 `@layer …;` 层顺序语句');
const layerStatement = statements[0];
const parts = [...indexCss.matchAll(/@import\s+'\.\/([\w.-]+\.css)';/g)].map((match) => match[1]);
if (!parts.length) throw new Error('editor.css 没有 @import 分片');

/** 去掉分片自带的层顺序语句（产物开头统一声明一次），顺带把分片内部的缩进去掉省字节 */
const stripStatement = (css) => css.replace(/^@layer\s+[\w.,\s-]+;$/m, '').replace(/^ {2}/gm, '').trim();

const styleDir = path.join(outDir, 'style');
mkdirSync(styleDir, { recursive: true });
const bundle = [`/* webpager · 全量样式（${parts.length} 个分片按层顺序拼合） */`, layerStatement, ''];
for (const part of parts) {
  const css = readCss(part);
  // 分片单独分发时补上自己的层顺序语句：只引一块也不会把层序搞反
  writeFileSync(path.join(styleDir, part), `${layerStatement}\n\n${css.trim()}\n`, 'utf8');
  bundle.push(stripStatement(css), '');
}
bundle.push(readCss('scrollbars.css'));
writeFileSync(path.join(outDir, 'webpager.css'), `${bundle.join('\n')}\n`, 'utf8');

// 给宿主项目一个可直接运行的示例页，便于自查产物是否正常
const demoSource = path.join(projectRoot, 'scripts/lib-demo.html');
if (existsSync(demoSource)) copyFileSync(demoSource, path.join(outDir, 'demo.html'));

console.log('[lib] 完成：');
for (const file of ['webpager.js', 'webpager.umd.cjs', 'webpager.css']) {
  console.log(`  ${file}  ${kb(path.join(outDir, file))}`);
}
for (const file of ['react.js', 'vue.js', 'element.js']) {
  console.log(`  adapters/${file}  ${kb(path.join(outDir, 'adapters', file))}`);
}
console.log(`  collab.js      ${kb(path.join(outDir, 'collab.js'))}  （webpager/collab，协作宿主才下载）`);
console.log(`  ai.js          ${kb(path.join(outDir, 'ai.js'))}  （webpager/ai，接 AI 生成的宿主才下载）`);
console.log(`  plugins.js     ${kb(path.join(outDir, 'plugins.js'))}  （webpager/plugins，装插件的宿主才下载）`);
console.log(`  locales/en.js  ${kb(path.join(outDir, 'locales', 'en.js'))}`);
console.log(`  style/*.css    ${parts.length} 个分片（按需引入用）`);
console.log(`  types/     ${existsSync(path.join(outDir, 'types')) ? '已生成' : '缺失'}`);