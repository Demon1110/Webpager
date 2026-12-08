/**
 * Tailwind 运行时探针（§6.3）。
 *
 * 编辑器的画布样式依赖「运行时按需生成 utility CSS + 注入 <style>」。沙箱、CSP、
 * 或者宿主自己的样式隔离都可能让这一步失效，此时导出站点会大面积掉样式。
 * 探针放一个 `<div class="p-4">` 进画布，等 `padding top` 真的变成 16px：
 * - 变成 16px：运行时正常，`normal`；
 * - 等到超时还是 0：降级成 `restricted`（意图全落覆盖类、不产出 utilities.css）。
 */

export type RuntimeMode = 'normal' | 'restricted';

export interface ProbeOptions {
  /** 最长等待（ms），默认 1200：给运行时 style 注入留出首帧时间 */
  timeoutMs?: number;
  /** 轮询间隔（ms），默认 50 */
  intervalMs?: number;
  /**
   * 探测前先确保 `.p-4` 规则真的被生成。
   * 运行时是按「画布现有类名」增量生成 CSS 的：空工程 / 不用 p-4 的工程里
   * `p-4` 根本不存在规则。不先 prepare 就会永远测不到 16px，误判成受限。
   */
  prepare?: () => void;
}

/** 单次判定：读 `padding-top` 是否为 16px（`p-4` = 1rem） */
function paddingReady(host: HTMLElement): boolean {
  const probe = host.ownerDocument.createElement('div');
  probe.className = 'p-4';
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:0;height:0;visibility:hidden';
  host.append(probe);
  let ready = false;
  try {
    const computed = host.ownerDocument.defaultView?.getComputedStyle(probe);
    ready = Math.round(parseFloat(computed?.paddingTop ?? '0')) === 16;
  } catch {
    ready = false;
  } finally {
    probe.remove();
  }
  return ready;
}

/**
 * 探针主入口：`true` = 运行时可用。
 * 没有 `getComputedStyle`（非浏览器环境）直接判 false，调用方据此进受限模式。
 */
export async function probeTailwindRuntime(host: HTMLElement, options: ProbeOptions = {}): Promise<boolean> {
  if (typeof host.ownerDocument?.defaultView?.getComputedStyle !== 'function') return false;
  // 先请运行时把 `p-4` 写进 style，否则空工程里这条规则压根不存在
  try {
    options.prepare?.();
  } catch {
    // prepare 失败就按原样测；调用方可以从返回 false 里判断降级
  }
  if (paddingReady(host)) return true;
  const timeoutMs = options.timeoutMs ?? 1200;
  const intervalMs = options.intervalMs ?? 50;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    if (paddingReady(host)) return true;
  }
  return false;
}
