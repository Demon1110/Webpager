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
 * 3. `CHANGELOG.md` 的待发布段标题（改成 `## [x.y.z] - 日期`）。
 *    标题写法放宽：`[Unreleased]` / `[未发布]` / `[待发布]`、带不带方括号、带不带日期都认；
 *    新版本号已有独立标题就放过。两者都没有时补一节占位（加 `--strict-changelog` 才报错），
 *    避免因为标题换了种写法就把整条发布流水线卡死。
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

// 已存在的 tag 一律拒绝：撞号会让「发布」指向另一份代码。
// 先看本地 tag；本地没有再去远端问一次（CI 是浅克隆，本地往往没有 tag，只查本地等于没查）。
function tagExists(tag) {
  try {
    if (
      execFileSync('git', ['tag', '-l', tag], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim()
    )
      return true;
  } catch {
    // git 不可用就跳过这一路
  }
  try {
    const remote = execFileSync('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    return remote.length > 0;
  } catch {
    // 没网 / 没 origin：只当查不到，不阻断
    return false;
  }
}

if (tagExists(`v${next}`)) throw new Error(`tag v${next} 已存在，拒绝覆盖；请改用更大的版本号`);

console.log(`[version] ${current} → ${next}${explicit ? '（指定）' : `（${bump}）`}`);

// package.json
pkg.version = next;
// package-lock.json：根 version + packages[""].version，顺序与格式尽量原样保留
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
lock.version = next;
if (lock.packages?.['']) lock.packages[''].version = next;

// CHANGELOG
let changelog = readFileSync(changelogPath, 'utf8');
// CI 跑在 UTC，凌晨发版会算成前一天；仓库讲的是北京时间
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());
const strictChangelog = args.includes('--strict-changelog');

// 标题写法放宽到「人怎么顺手怎么写的都认」：
// [Unreleased] / [未发布] / [待发布] / 未发布 / [0.3.2] / v0.3.2，日期可有可无，连接符 - – — 都行
const BRACKET = /^##[ \t]+\[([^\]]+)\](?:[ \t]*[-–—][ \t]*(\d{4}[-/]\d{1,2}[-/]\d{1,2}))?[ \t]*$/;
const PLAIN_VERSION = /^##[ \t]+v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)(?:[ \t]*[-–—][ \t]*(\d{4}[-/]\d{1,2}[-/]\d{1,2}))?[ \t]*$/;
const BARE_PENDING = /^##[ \t]+(unreleased|未发布|待发布|尚未发布)[ \t]*$/i;
const PENDING = /^(unreleased|未发布|待发布|尚未发布)$/i;
const normalize = (name) => name.trim().replace(/^v(?=\d)/i, '');

function headingOf(line) {
  const bracket = BRACKET.exec(line);
  if (bracket) return { name: normalize(bracket[1]), date: bracket[2] ?? null };
  const plain = PLAIN_VERSION.exec(line);
  if (plain) return { name: normalize(plain[1]), date: plain[2] ?? null };
  const bare = BARE_PENDING.exec(line);
  if (bare) return { name: bare[1], date: null };
  return null;
}

const eol = changelog.includes('\r\n') ? '\r\n' : '\n';
const lines = changelog.split(eol);
let pendingIndex = -1;
let hasTarget = false;
let firstReleaseIndex = -1;
for (let i = 0; i < lines.length; i += 1) {
  const heading = headingOf(lines[i]);
  if (!heading) continue;
  if (PENDING.test(heading.name)) {
    if (pendingIndex < 0) pendingIndex = i;
  } else {
    if (heading.name === next) hasTarget = true;
    if (firstReleaseIndex < 0) firstReleaseIndex = i;
  }
}

const targetHeading = `## [${next}] - ${today}`;
if (hasTarget) {
  console.log(`[version] CHANGELOG：已有 [${next}] 段，跳过`);
} else if (pendingIndex >= 0) {
  console.log(`[version] CHANGELOG：${lines[pendingIndex].trim()} → ${targetHeading}`);
  lines[pendingIndex] = targetHeading;
  changelog = lines.join(eol);
} else if (strictChangelog) {
  throw new Error(
    `CHANGELOG.md 里既没有待发布段（[Unreleased] / [未发布] / [待发布]），也没有 [${next}] 段。` +
      `严格模式下拒绝发版：先补一节变更说明，或直接写 "${targetHeading}" 再重跑。`
  );
} else {
  // 容忍：就地补一节占位，人再补内容。标题的写法与 CONVENTION 一致，占位条目一眼能搜到。
  const section = [targetHeading, '', `- 发版脚本补建：本节缺少变更说明，请补充后提交。`, ''];
  if (firstReleaseIndex >= 0) lines.splice(firstReleaseIndex, 0, ...section);
  else lines.push('', ...section);
  changelog = lines.join(eol);
  console.warn(
    `[version] CHANGELOG：既没待发布段也没 [${next}] 段，已在顶部补一节占位——记得把变更说明写进去` +
      `（想改回硬失败就加 --strict-changelog）`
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