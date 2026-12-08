import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 与 vite.lib.config.ts 保持一致：lib 入口引用了构建期注入的版本号
  define: {
    __WP_VERSION__: JSON.stringify('test')
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts']
  }
});