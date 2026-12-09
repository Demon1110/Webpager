import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * `@demon1110/webpager/ai` 的构建（ESM only，自包含）。
 *
 * 与 `vite.collab.config.ts` 同一个理由：主入口是 `es + umd` 双格式，UMD 只允许单一入口；
 * AI 子入口只服务打包器用户，不需要 UMD，所以独立成一份。
 *
 * 不 external 内核：这个 chunk 只用到解析管线、类名解析与片段生成几个纯函数，
 * 打进来几百字节，换来「宿主不用配 external，也不会出现两份类名表」。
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
      entry: { ai: 'src/lib/ai.ts' },
      formats: ['es']
    },
    rollupOptions: {
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'ai-[hash].js'
      }
    }
  }
});