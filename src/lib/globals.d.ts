/**
 * 构建期注入的全局常量（vite `define`）。
 * 单独放 d.ts：lib 源码要能通过 `tsc --noEmit`，测试环境由 vitest.config 提供同值。
 */
declare const __WP_VERSION__: string;