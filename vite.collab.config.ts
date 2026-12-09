import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * `@demon1110/webpager/collab` 的构建（ESM only，自包含）。
 *
 * 为什么单独一份配置而不是并进 `vite.lib.config.ts`：那里是 `es + umd` 双格式，
 * UMD 要求单一入口，塞进第二个入口会直接报错。协作只服务打包器用户，
 * 不需要 UMD，所以独立成一份，跟 `vite.adapters.config.ts` 一个套路。
 *
 * 不 external 内核：这个 chunk 只用 `model/project` 的 `resolvePath` 等纯函数，
 * 打进来自增几百字节，换来「宿主不用配 external、不会出两份 CRDT 状态」。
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
      entry: { collab: 'src/lib/collab.ts' },
      formats: ['es']
    },
    rollupOptions: {
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'collab-[hash].js'
      }
    }
  }
});