/**
 * 读屏播报（aria-live）的**唯一入口**。
 *
 * 之前只有「模式切换」会播报，用的是 `modeChrome` 里临时创建的一块活区；选中变化、
 * 模态开关都属于「视觉发生了变化但读屏用户收不到」的场景。这里把它收成一条通道：
 * 全编辑器只有一块 `.wp-css-announcer`，后写覆盖先写。
 *
 * 为什么不各建一块：多个 `aria-live=polite` 区域几乎同时更新时，朗读顺序由浏览器的
 * 队列实现决定，用户会听到「只读模式」和「已选中 h2」交错。一条通道 + `aria-atomic`
 * 至少保证每次念的是一句完整的话。
 *
 * 位置：挂在编辑器根（`.wp-app`）的最后一个子节点，视觉上由 CSS 裁成 1px（`.wp-css-announcer`）。
 */
import { ancestorsOf } from '../model/treeIterator';
import type { Node } from '../model/types';

const CLASS = 'wp-css-announcer';

/** 取（必要时创建）播报节点；宿主重绘外壳时会丢，所以每次都按需找 */
export function announcerOf(root: HTMLElement): HTMLElement {
  let live = root.querySelector<HTMLElement>(`:scope > .${CLASS}`);
  if (!live) {
    live = document.createElement('p');
    live.className = CLASS;
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    // 整句替换而不是只念变动的字符，读屏才会念「已选中 h2 · 第 2 层」而不是「h2 第」
    live.setAttribute('aria-atomic', 'true');
    root.append(live);
  }
  return live;
}

/**
 * 播一条。
 *
 * 与当前内容完全相同时直接跳过：画布重绘、`editor:render` 触发都会再次经过选中通知，
 * 同一个节点被反复念一遍是很烦的事（真实读屏还会打断上一条）。
 */
export function announce(root: HTMLElement, text: string): void {
  const live = announcerOf(root);
  if (live.textContent === text) return;
  live.textContent = text;
}

/** 销毁时抹掉播报节点：宿主容器要恢复原样 */
export function clearAnnouncer(root: HTMLElement): void {
  root.querySelector(`:scope > .${CLASS}`)?.remove();
}

/**
 * 把选中的节点描述成一句可听的话：`h2 · 第 2 层 · 「这是标题」`。
 *
 * 标签名直接用 `node.tag` 而不是翻译过的「标题/段落」：一是语言中性（英文宿主不必再配一遍），
 * 二是读屏念 `h2` 时指向的是真实语义，比「标题」更准。
 */
export function selectionLabel(node: Node, depth: number): string {
  const parts: string[] = [];
  parts.push(node.kind === 'text' ? '文本' : node.tag);
  parts.push(`第 ${depth} 层`);
  const snippet = textPreview(node);
  if (snippet) parts.push(`「${snippet}」`);
  return parts.join(' · ');
}

/** 子树里第一段非空文本，压平空白并截到 24 字（太长会把层级挤出朗读窗口） */
function textPreview(node: Node): string {
  const raw = node.kind === 'text' ? node.text : firstText(node);
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

function firstText(node: Node): string {
  if (node.kind === 'text') return node.text;
  for (const child of node.children ?? []) {
    const hit = firstText(child);
    if (hit.trim()) return hit;
  }
  return '';
}

export interface SelectionA11yHost {
  /** 编辑器根（`.wp-app`）：活区挂在这里 */
  root: HTMLElement;
  /** 订阅选中变化，回调拿到节点 id（null = 取消选中） */
  subscribe(listener: (id: string | null) => void): void;
  /** 当前页面的根节点：算层级用 */
  pageRoot(): Node;
  t(path: string, params?: Record<string, string | number>): string;
}

/**
 * 把「选中变化 → 播报」接上。
 *
 * 放在这里而不是 `EditorApp` 里：`app.ts` 已经有 5000 行预算上限（`tests/architecture-rules.test.ts`），
 * 而这套逻辑是纯投影（读状态、拼句子、写一块 DOM），和 `modeChrome` 同类。
 * `EditorApp` 只交出「怎么订阅 / 根在哪 / 文案怎么取」四个能力。
 */
export function bindSelectionA11y(host: SelectionA11yHost): void {
  host.subscribe((id) => {
    if (id === null) {
      announce(host.root, host.t('已取消选中'));
      return;
    }
    const root = host.pageRoot();
    const node = find(root, id);
    if (!node) return;
    // 层级从页面根算起：根的直接子节点是第 1 层，与图层面板缩进一致
    const depth = ancestorsOf(root, id).length;
    announce(host.root, host.t('已选中 {name}', { name: selectionLabel(node, depth) }));
  });
}

/** 只在这个小模块里用一次：`resolvePath` 需要路径，`ancestorsOf` 只给祖先，直接遍历更省事 */
function find(node: Node, id: string): Node | null {
  if (node.id === id) return node;
  if (node.kind === 'text') return null;
  for (const child of node.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
}