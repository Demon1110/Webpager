/**
 * 环境能力探测（SSR 安全）。
 *
 * 为什么需要它：`createEditor()` 一进去就要 `document.querySelector`、`ResizeObserver`、
 * `CSS.escape` 这些浏览器 API。Next/Nuxt/Astro 里「模块在服务端被 import」是常态，
 * 没有探测的话宿主只能靠 try/catch 兜，错误信息还很难读。
 *
 * 探测分两档：
 * - `isSupported()`：布尔，宿主用来在 `typeof window === 'undefined'` 分支里提前返回；
 * - `assertSupported()`：拿不到就抛一条能直接照做的错误（`createEditor()` 内部用）。
 */

export interface SupportReport {
  /** 能否在这里跑编辑器 */
  ok: boolean;
  /** 缺什么（`ok: true` 时为空数组） */
  missing: string[];
}

interface Probe {
  name: string;
  hint: string;
  test: () => boolean;
}

const PROBES: Probe[] = [
  {
    name: 'document',
    hint: '没有 DOM：服务端渲染阶段不要调 createEditor()，等到 onMounted / useEffect 再挂载',
    test: () => typeof document !== 'undefined' && !!document.createElement
  },
  {
    name: 'PointerEvent',
    hint: '缺 Pointer Events：拖拽依赖 pointerdown/pointermove（IE11 及更早不支持）',
    test: () => typeof window !== 'undefined' && 'PointerEvent' in window
  },
  {
    name: 'CSS.escape',
    hint: '缺 CSS.escape：节点 id 要拼选择器，请引 polyfill（core-js）',
    test: () => typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
  },
  {
    name: 'structuredClone',
    hint: '缺 structuredClone：撤销快照与工程深拷贝都靠它，需 Node 17+ 或现代浏览器',
    test: () => typeof structuredClone === 'function'
  }
];

/** 逐项探测，返回完整报告（不去抛错，宿主可以自己决定怎么提示） */
export function getSupportReport(): SupportReport {
  const missing: string[] = [];
  for (const probe of PROBES) {
    let ok = false;
    try {
      ok = probe.test();
    } catch {
      ok = false;
    }
    if (!ok) missing.push(probe.name);
  }
  return { ok: missing.length === 0, missing };
}

/** 能否在当前环境跑编辑器 */
export function isSupported(): boolean {
  return getSupportReport().ok;
}

/** 缺能力时抛错，错误信息里带上「缺什么 + 怎么办」 */
export function assertSupported(): void {
  const { ok, missing } = getSupportReport();
  if (ok) return;
  const details = missing.map((name) => `${name}（${PROBES.find((p) => p.name === name)?.hint ?? ''}）`).join('；');
  throw new Error(`[webpager] 当前环境不满足运行条件：${details}`);
}