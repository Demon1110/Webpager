import { defineConfig } from 'vitest/config';

export default defineConfig({
  // vitest 的模块图缓存默认落在系统临时目录，沙箱里那里常常不可写（EPERM），
  // 后果是某个测试文件整份不跑、而汇总仍然是绿的。落到项目内即可稳定复现。
  cacheDir: '.vitest-cache',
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