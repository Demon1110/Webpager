/**
 * lockfile 体检（`npm run check:lock`，已挂进 verify）。
 *
 * 只查一件事：`package-lock.json` 里 `resolved` 指向的 tarball 是否都在官方 registry。
 *
 * 为什么值得单开一道闸：开发者本机 `npm config set registry` 指向镜像时，`npm i` 会把镜像
 * 地址写进 lock；此后 npm 12 起 `allow-remote` 默认 `none`，只要 resolved 的主机跟当前
 * registry 不一致，就被判定为 remote tarball 直接拒绝（EALLOWREMOTE），
 * CI 与别人的机器上 `npm ci` 全挂——本地却完全正常，排查成本很高。
 *
 * 允许名单只放官方源；确实要从别处取（私有 registry、GitHub tarball）时，把主机加进
 * ALLOWED_HOSTS 并在 PR 里说明原因，不要为了过闸删掉这条检查。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_HOSTS = new Set(['registry.npmjs.org']);

const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const offenders = [];
let checked = 0;

for (const [name, pkg] of Object.entries(lock.packages ?? {})) {
  const resolved = pkg?.resolved;
  if (typeof resolved !== 'string' || !resolved.startsWith('http')) continue;
  const host = new URL(resolved).host;
  checked += 1;
  if (!ALLOWED_HOSTS.has(host)) offenders.push({ name: name || '(root)', host, resolved });
}

if (offenders.length) {
  const sample = offenders.slice(0, 5).map((o) => `  ${o.name} → ${o.host}`).join('\n');
  console.error(
    `[check:lock] ${offenders.length} 条 resolved 不在官方 registry：\n${sample}\n` +
      `修法：把 resolved 的主机换成 registry.npmjs.org（路径与 integrity 不用动），` +
      `或临时关掉本机镜像后跑 npm install --package-lock-only。`
  );
  process.exit(1);
}

console.log(`[check:lock] ok：${checked} 条 resolved 都在 ${[...ALLOWED_HOSTS].join(' / ')}`);