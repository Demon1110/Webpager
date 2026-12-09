import { defineConfig } from '@playwright/test';

/**
 * 真实浏览器冒烟（P9）。
 *
 * 为什么要有这一层：`tests/**` 跑在 jsdom 里，**没有布局**——`getBoundingClientRect()`
 * 全返回 0，`elementFromPoint()` 永远 null，Pointer 事件也只是合成对象。
 * 所以「三栏宽度 / 拖动分栏线 / 拖拽落点判定 / 只读时光标」这些只能在真浏览器里验。
 *
 * 只跑一个浏览器：拦的问题（布局、Pointer、`data-wp-mode` 样式命中）不是引擎差异问题，
 * 跨浏览器回归交给发布前的本地手测，压住 CI 时间。
 *
 * 走**系统已装的 Edge/Chrome**（`channel`），而不是 `playwright install chromium` 下载的那份：
 * 内网/代理环境下 CDN 常常拉不下来，而 Windows 自带 Edge、开发机基本都有 Chrome。
 * 换浏览器：`WP_E2E_CHANNEL=chrome npx playwright test`。
 */
const channel = process.env.WP_E2E_CHANNEL ?? 'msedge';

export default defineConfig({
  testDir: 'tests/e2e',
  // dev server 只有一个，串行跑，避免两条用例同时改同一份 localStorage
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['list']],
  use: {
    channel,
    baseURL: 'http://localhost:5183',
    // 固定视口：编辑器有窄屏媒体查询，窗口大小不定会让布局断言飘
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: 'npx vite --port 5183 --strictPort',
    url: 'http://localhost:5183',
    reuseExistingServer: true,
    timeout: 60_000,
    stdout: 'ignore',
    stderr: 'pipe'
  }
});