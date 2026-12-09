import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * `@demon1110/webpager/plugins` 的构建（ESM only，自包含）。
 *
 * 与 `vite.collab.config.ts` / `vite.ai.config.ts` 同一个理由：主入口是 `es + umd` 双格式，
 * UMD 只允许单一入口；插件集合只服务打包器用户，不需要 UMD，所以独立成一份。
 *
 * 插件全部打进来（notes / stats / icons）：这是「一份集合」的代价，换来宿主只引一个路径。
 * 真在意字节的宿主可以在应用里按需 `import('@demon1110/webpager/plugins')`，而不是静态引入。
 */
export default defineConfig({
  define: {
    __WP_VERSION__: JSON.stringify(pkg.version)
  },
  build: {
    target: 'es2022',
    outDir: 'dist-lib',
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: true,
    lib: {
      entry: { plugins: 'src/lib/plugins.ts' },
      formats: ['es']
    },
    rollupOptions: {
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'plugins-[hash].js'
      }
    }
  }
});