/**
 * 版本号递增（发布流水线用，也可本地手动跑）。
 *
 *    node scripts/bump-version.mjs --bump patch|minor|major
 *    node scripts/bump-version.mjs --set 0.3.1
 *    node scripts/bump-version.mjs --bump patch --dry-run
 *
 * 一次改三处，保证「版本号只有一个来源、但多个文件必须同步」这件事不会漏：
 * 1. `package.json` 的 `version`（构建期 `__WP_VERSION__` 从这里注入）；
 * 2. `package-lock.json` 的两处版本（根 `version` 与 `packages[""]` 的 `version`，
 *    漏掉后者 `npm ci` 会报 lock 与 package 不一致）；
 * 3. `CHANGELOG.md` 的 `## [未发布]` 段标题（改成 `## [x.y.z] - 日期`）。
 *    没有 `[未发布]` 段时：新版本号已有独立标题就放过，否则报错——发版必须有人写过变更日志。
 *
 * 语义提醒：本项目 `0.x` 阶段 `minor` 即破坏点，`--bump minor` 会跳一位并归零修订号。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const readFlag = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const dryRun = args.includes('--dry-run');

const pkgPath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const changelogPath = path.join(root, 'CHANGELOG.md');

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const current = String(pkg.version);

function nextVersion(from, bump) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(from);
  if (!match) throw new Error(`现有版本号不是 x.y.z：${from}`);
  let [, major, minor, patch] = match.map(Number);
  if (bump === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === 'minor') {
    minor += 1;
    patch = 0;
  } else if (bump === 'patch') {
    patch += 1;
  } else {
    throw new Error(`未知的递增方式：${bump}`);
  }
  return `${major}.${minor}.${patch}`;
}

const explicit = readFlag('--set', null);
const bump = readFlag('--bump', explicit ? null : 'patch');
const next = explicit ?? nextVersion(current, bump);

if (next === current) throw new Error(`新版本与当前版本相同：${current}`);

// 已存在的 tag 一律拒绝：撞号会让「发布」指向另一份代码
try {
  const existing = execFileSync('git', ['tag', '-l', `v${next}`], { cwd: root, encoding: 'utf8' }).trim();
  if (existing) throw new Error(`tag v${next} 已存在，拒绝覆盖；请改用更大的版本号`);
} catch (error) {
  // git 不可用（比如在无 git 的环境里跑脚本）只提示，不阻断
  if (error instanceof Error && error.message.includes('tag v')) throw error;
}

console.log(`[version] ${current} → ${next}${explicit ? '（指定）' : `（${bump}）`}`);

// package.json
pkg.version = next;
// package-lock.json：根 version + packages[""].version，顺序与格式尽量原样保留
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
lock.version = next;
if (lock.packages?.['']) lock.packages[''].version = next;

// CHANGELOG
let changelog = readFileSync(changelogPath, 'utf8');
const today = new Date().toISOString().slice(0, 10);
if (/^## \[未发布\]$/m.test(changelog)) {
  changelog = changelog.replace(/^## \[未发布\]$/m, `## [${next}] - ${today}`);
  console.log(`[version] CHANGELOG：[未发布] → [${next}] - ${today}`);
} else if (new RegExp(`^## \\[${next.replace(/\./g, '\\.')}\\]`, 'm').test(changelog)) {
  console.log(`[version] CHANGELOG：已有 [${next}] 段，跳过`);
} else {
  throw new Error(
    `CHANGELOG.md 里既没有 [未发布] 段、也没有 [${next}] 段。发版必须留下变更说明：` +
      `先加一节 "## [未发布]"，或直接写 "## [${next}] - ${today}"，再重跑。`
  );
}

if (dryRun) {
  console.log('[version] --dry-run：不写文件');
} else {
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
  writeFileSync(changelogPath, changelog, 'utf8');
  console.log('[version] 已写入 package.json / package-lock.json / CHANGELOG.md');
}

// 给 Actions 用：没有 GITHUB_OUTPUT 就静默跳过，本地跑不受影响
const outputFile = process.env.GITHUB_OUTPUT;
if (outputFile) {
  writeFileSync(outputFile, `version=${next}\ntag=v${next}\n`, { flag: 'a' });
}