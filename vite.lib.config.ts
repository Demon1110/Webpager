import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * 库构建（对外分发）：与 `vite.config.ts`（应用构建）分开，避免互相牵制。
 *
 * - `es`  → `dist-lib/webpager.js`（打包器 / Vite / webpack 用户）
 * - `umd` → `dist-lib/webpager.umd.cjs`（`<script>` 直出，全局名 `Webpager`）
 * - 运行时零依赖，所以没有 `external`；全部打进产物
 * - 样式走 `?inline` 编成字符串，`injectEditorStyles()` 一行可用；
 *   另有 `webpager.css` 给 `<link>` 用户（由 scripts/build-lib.mjs 复制）
 */
export default defineConfig({
  define: {
    __WP_VERSION__: JSON.stringify(pkg.version)
  },
  build: {
    target: 'es2022',
    outDir: 'dist-lib',
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: true,
    lib: {
      entry: 'src/lib/index.ts',
      name: 'Webpager',
      formats: ['es', 'umd'],
      fileName: (format) => (format === 'es' ? 'webpager.js' : 'webpager.umd.cjs')
    }
  }
});