import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 与 vite.lib.config.ts 保持一致：lib 入口引用了构建期注入的版本号
  define: {
    __WP_VERSION__: JSON.stringify('test')
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    // 默认 vitest 把 CSS 导入换成空串（`?raw` 也一起变空）。分层守卫要读分片源码做纯文本断言，
    // 比在浏览器里量级联便宜得多，所以这里打开 CSS 处理。
    css: true
  }
});