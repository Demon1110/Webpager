/**
 * 把 `tests/e2e/css-budget.spec.ts` 的实测结果落盘。
 *
 * 为什么绕一圈：仓库的 tsconfig 没有 `@types/node`，e2e 用例里不能 import `node:fs`。
 * 所以用例只把 JSON 打进 stdout，由这个脚本捞出来写到 `docs/metrics/first-screen-css.json`。
 *
 * 用法：`npm run measure:css`（先 build:lib 拿静态体积，再起 dev server 量命中率）。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const playwrightBin = path.join(projectRoot, 'node_modules/@playwright/test/cli.js');

const output = execFileSync(process.execPath, [playwrightBin, 'test', 'tests/e2e/css-budget.spec.ts', '--reporter=list'], {
  cwd: projectRoot,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, WP_CSS_JSON: '1' }
});

const match = output.match(/\[css-e2e-json\]\s*(\{.*\})\s*$/m);
if (!match) throw new Error('e2e 没有输出 [css-e2e-json]，先单独跑一次看原因');

const report = JSON.parse(match[1]);
const dir = path.join(projectRoot, 'docs/metrics');
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'first-screen-css.json');
writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`[css] 命中率明细已写入 ${path.relative(projectRoot, file)}`);