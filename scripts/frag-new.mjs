/**
 * 片段脚手架：`npm run frag:new -- <id>`
 * 生成 fragments/<id>/ 目录骨架（fragment.json / template.html / style.css）。
 */
import { mkdir, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';

const id = process.argv[2];

if (!id) {
  console.error('用法：npm run frag:new -- <id>');
  process.exit(1);
}

if (!/^[a-z][a-z0-9-]{2,30}$/.test(id)) {
  console.error('片段 id 需匹配 ^[a-z][a-z0-9-]{2,30}$');
  process.exit(1);
}

const dir = join('src', 'fragments', id);

try {
  await access(dir);
  console.error(`目录已存在：${dir}`);
  process.exit(1);
} catch {
  // 不存在，继续
}

const manifest = {
  id,
  name: id,
  version: '1.0.0',
  group: 'content',
  // scopeClass 由构建脚本按目录内容生成，此处占位
  scopeClass: `wp-f-${id}-00000000`,
  params: [],
  slots: []
};

await mkdir(dir, { recursive: true });
await writeFile(join(dir, 'fragment.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
await writeFile(join(dir, 'template.html'), `<section class="wp-${id}">${id}</section>\n`, 'utf8');
await writeFile(join(dir, 'style.css'), `.wp-f-${id}-00000000 { display: block; }\n`, 'utf8');

console.log(`已创建片段骨架：${dir}`);
