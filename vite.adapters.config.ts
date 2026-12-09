import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * 把 external 掉的 `../createEditor` 改写成同级产物 `../webpager.js`。
 *
 * 为什么不用 `output.paths`：Rollup 只对**非相对**的 external id 应用 paths 映射，
 * 相对 id 会原样输出，`dist-lib/adapters/*.js` 里就会出现 `import "../createEditor"` 这种
 * 宿主解析不了的路径（产物里没有这个文件）。这里在 renderChunk 里做一次字符串替换，
 * 行为可预期，也只作用于适配层这个构建。
 */
function rewriteCoreImport(): Plugin {
  return {
    name: 'rewrite-core-import',
    renderChunk(code) {
      return code
        .replace(/(from\s*)"\.\.\/createEditor"/g, '$1"../webpager.js"')
        .replace(/(from\s*)'\.\.\/createEditor'/g, "$1'../webpager.js'")
        .replace(/(import\s*\()"\.\.\/createEditor"/g, '$1"../webpager.js"');
    }
  };
}

/**
 * 框架适配层 + 英文语言包的构建（ESM only）。
 *
 * 入口分别对应 `@demon1110/webpager/react`、`@demon1110/webpager/vue`、`@demon1110/webpager/element`、`@demon1110/webpager/locales/en`：
 * - `react` / `vue` 是 peerDependency，**必须** external —— 打进来会造出两份 React；
 * - 编辑器内核本身也 external，改写成 `../webpager.js`，这样适配层只有几 KB，
 *   宿主只装一份内核；内核与适配层必须同版本（否则会出现两份模式状态机）。
 * - 语言包不依赖内核，单独一个 chunk，宿主不用就一个字节都不下。
 * - 适配层不做 UMD：`<script>` 用户直接用 `<wp-editor>` 时，也应该是先用 UMD 引入内核，
 *   再引 element 那个 ESM 文件（或自己 `customElements.define`）。
 */
export default defineConfig({
  plugins: [rewriteCoreImport()],
  define: {
    __WP_VERSION__: JSON.stringify(pkg.version)
  },
  build: {
    target: 'es2022',
    // 产物直接落到 dist-lib 下（`adapters/`、`locales/` 由 entry 名决定），
    // 追加写：内核那一步已经清空过目录
    outDir: 'dist-lib',
    emptyOutDir: false,
    cssCodeSplit: false,
    // 适配层总共不到 5KB，sourcemap 的收益抵不上「改写了 import 之后 map 失真」的成本
    sourcemap: false,
    lib: {
      entry: {
        'adapters/react': 'src/lib/adapters/react.ts',
        'adapters/vue': 'src/lib/adapters/vue.ts',
        'adapters/element': 'src/lib/adapters/customElement.ts',
        'locales/en': 'src/lib/locales/en.ts'
      },
      formats: ['es']
    },
    rollupOptions: {
      external: ['react', 'vue', '../createEditor'],
      output: {
        entryFileNames: '[name].js',
        // 三个适配层共用同一个 attach 助手，Rollup 会把它拆成共享 chunk；
        // 放进 adapters/ 与入口同目录，宿主只需 import '@demon1110/webpager/react'，不用关心这个文件
        chunkFileNames: 'adapters/shared-[hash].js'
      }
    }
  }
});