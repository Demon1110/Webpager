/**
 * 发版前的「包里到底有什么」校验。
 *
 * 为什么需要它：`npm publish` 只看 `files` 白名单，**不看** `exports` 指向的文件是否存在。
 * 少打一个 `dist-lib/collab.js`、少一个 `types/lib/collab.d.ts`，本地全部测试都是绿的，
 * 装到别人项目里才发现 `import '@demon1110/webpager/collab'` 直接崩。所以这里反过来做：
 * 先解析 `exports` / `main` / `module` / `types` 里的每个路径，再逐条核对它是否在 `npm pack` 的文件清单里。
 *
 * 用法：`npm run check:pack`（需要先 `npm run build:lib`；`npm run verify` 已包含）。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));

/**
 * 找到「怎么调 npm」。
 *
 * 不能假设 npm 就躺在 `dirname(process.execPath)/node_modules/npm`：那是官方 Node 安装包的布局，
 * GitHub Actions 的 setup-node、nvm、Volta、pnpm 都不长这样（CI 上就因为这个直接 MODULE_NOT_FOUND）。
 * 优先用 npm 自己注入的 `npm_execpath`（`npm run` 里一定有），它可能是 .js 也可能是垫片脚本；
 * 都拿不到时退回 PATH 上的 npm，Windows 需要 shell 才能执行 .cmd。
 */
function npmInvocation(args) {
  const execpath = process.env.npm_execpath;
  if (execpath) {
    return /\.(c|m)?js$/.test(execpath)
      ? { cmd: process.execPath, args: [execpath, ...args], shell: false }
      : { cmd: execpath, args, shell: false };
  }
  return { cmd: 'npm', args, shell: process.platform === 'win32' };
}

/** `npm pack --dry-run --json` 给出的是相对路径（含 `package/` 前缀的那份在旧版本才有，这里统一去掉） */
function packedFiles() {
  let raw;
  try {
    const { cmd, args, shell } = npmInvocation(['pack', '--dry-run', '--json']);
    raw = execFileSync(cmd, args, {
      cwd: projectRoot,
      encoding: 'utf8',
      shell,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (error) {
    throw new Error(`npm pack --dry-run 失败：${error.stderr ?? error.message}`);
  }
  const [entry] = JSON.parse(raw);
  return new Set(entry.files.map((file) => file.path));
}

/** 把 `exports` 里所有字符串叶子收集成「入口 → 路径」 */
function exportTargets(exportsField) {
  const out = [];
  const walk = (value, trail) => {
    if (typeof value === 'string') {
      out.push({ entry: trail, file: value });
      return;
    }
    if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) walk(inner, trail ? `${trail} → ${key}` : key);
    }
  };
  walk(exportsField, '');
  return out;
}

const files = packedFiles();
const targets = exportTargets(pkg.exports).map((item) => ({ ...item, file: item.file.replace(/^\.\//, '') }));

// 通配入口（`./style/*.css`）在 exports 里是模式，只能按目录校验
const wildcards = targets.filter((item) => item.file.includes('*'));
const exact = targets.filter((item) => !item.file.includes('*'));

const missing = exact.filter((item) => !files.has(item.file));
const packedByDir = (dir) => [...files].filter((file) => file.startsWith(dir));

const problems = [];
for (const item of missing) problems.push(`exports 指向的文件不在包里：${item.entry} → ${item.file}`);
for (const item of wildcards) {
  const dir = item.file.slice(0, item.file.lastIndexOf('*'));
  if (packedByDir(dir).length === 0) problems.push(`exports 通配目录在包里是空的：${item.entry} → ${item.file}`);
}
for (const key of ['main', 'module', 'types']) {
  if (pkg[key] && !files.has(pkg[key].replace(/^\.\//, ''))) problems.push(`${key} 指向的文件不在包里：${pkg[key]}`);
}
for (const required of ['LICENSE', 'README.md', 'CHANGELOG.md', 'package.json']) {
  if (!files.has(required)) problems.push(`发版必备文件没进包：${required}`);
}

if (problems.length > 0) {
  console.error('[pack] 校验失败：');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const cssCount = packedByDir('dist-lib/style/').length;
console.log(
  `[pack] 通过：${files.size} 个文件；${exact.length} 个精确入口全部命中，${wildcards.length} 个通配入口有内容；` +
    `style/ 分片 ${cssCount} 个；LICENSE / README / CHANGELOG 齐备`
);