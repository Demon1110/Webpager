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
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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

console.log('[lib] 1/3 打包 JS');
run([viteBin, 'build', '-c', 'vite.lib.config.ts']);

console.log('[lib] 2/3 生成类型声明');
run([tscBin, '-p', 'tsconfig.lib.json']);

console.log('[lib] 3/3 汇总 CSS');
const cssParts = ['editor.css', 'scrollbars.css'].map((name) =>
  readFileSync(path.join(projectRoot, 'src/editor/styles', name), 'utf8')
);
writeFileSync(path.join(outDir, 'webpager.css'), `${cssParts.join('\n')}\n`, 'utf8');

// 给宿主项目一个可直接运行的示例页，便于自查产物是否正常
const demoSource = path.join(projectRoot, 'scripts/lib-demo.html');
if (existsSync(demoSource)) copyFileSync(demoSource, path.join(outDir, 'demo.html'));

console.log('[lib] 完成：');
for (const file of ['webpager.js', 'webpager.umd.cjs', 'webpager.css']) {
  console.log(`  ${file}  ${kb(path.join(outDir, file))}`);
}
console.log(`  types/     ${existsSync(path.join(outDir, 'types')) ? '已生成' : '缺失'}`);