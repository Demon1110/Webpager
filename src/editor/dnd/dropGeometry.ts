/**
 * 落点几何：把「指针在哪儿」换算成「插到第几个兄弟之间」。
 *
 * 拆出来的原因：这段是拖拽里唯一有真实算法的部分（其余都是 DOM 与事件），
 * 放进控制器就只能靠真浏览器验；单独成纯函数后，jsdom 里拿假矩形就能测。
 *
 * ## 只认矩形，不认轴线常量
 *
 * 旧实现用「指针 Y 是否超过子元素中线」算下标，纵向堆叠时对，横向排布
 * （`flex` / `grid-cols-3`）就全错：拖动指针从左往右扫，Y 没变，下标一直是 0。
 * 这里先根据子元素矩形的相对位置判断主轴（`x` 还是 `y`），再按主轴比。
 *
 * ## 用「间隙距离」而不是「越过中线」
 *
 * 对每个可插入位置（0..n，共 n 个兄弟就有 n+1 个缝隙）算一个代表点：
 * 首尾取子元素外沿，中间取相邻两个的外沿中点；再算指针到这个点的距离
 * （垂直于主轴的方向按 0.6 加权，避免离得远的整行抢走落点）。
 * 取最小者。好处是空隙多大都吸附得稳，网格里也不会跳来跳去。
 */

export interface Box {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type Axis = 'x' | 'y';

/** 一组兄弟的排布主轴：多数子元素「同一行」→ x，否则 y */
export function detectAxis(boxes: Box[]): Axis {
  if (boxes.length < 2) return 'y';
  let rowPairs = 0;
  let colPairs = 0;
  for (let i = 1; i < boxes.length; i += 1) {
    const prev = boxes[i - 1]!;
    const next = boxes[i]!;
    const overlapY = Math.min(prev.bottom, next.bottom) - Math.max(prev.top, next.top);
    const overlapX = Math.min(prev.right, next.right) - Math.max(prev.left, next.left);
    // 同一行：垂直方向有重叠，水平方向错开
    if (overlapY > 0 && next.left >= prev.right - 2) rowPairs += 1;
    // 同一列：水平方向有重叠，垂直方向错开
    else if (overlapX > 0 && next.top >= prev.bottom - 2) colPairs += 1;
    // 换行（第一行最后一个到第二行第一个）：不算证据
  }
  return rowPairs > colPairs ? 'x' : 'y';
}

const span = (box: Box, axis: Axis): [number, number] =>
  axis === 'x' ? [box.left, box.right] : [box.top, box.bottom];

const crossSpan = (box: Box, axis: Axis): [number, number] =>
  axis === 'x' ? [box.top, box.bottom] : [box.left, box.right];

function distanceTo(target: number, [lo, hi]: [number, number]): number {
  if (target < lo) return lo - target;
  if (target > hi) return target - hi;
  return 0;
}

/**
 * 指针落在第几个缝隙（0 = 第一个子元素之前，n = 最后一个之后）。
 *
 * `weight` 是垂直方向的惩罚系数：光标在同一行内扫动时，离得远的行不该抢落点。
 */
export function nearestGap(boxes: Box[], point: { x: number; y: number }, weight = 0.6): number {
  if (boxes.length === 0) return 0;
  const axis = detectAxis(boxes);
  const at = axis === 'x' ? point.x : point.y;
  const cross = axis === 'x' ? point.y : point.x;

  let best = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let gap = 0; gap <= boxes.length; gap += 1) {
    let position: number;
    let crossRange: [number, number];
    if (gap === 0) {
      position = span(boxes[0]!, axis)[0];
      crossRange = crossSpan(boxes[0]!, axis);
    } else if (gap === boxes.length) {
      position = span(boxes[boxes.length - 1]!, axis)[1];
      crossRange = crossSpan(boxes[boxes.length - 1]!, axis);
    } else {
      const before = boxes[gap - 1]!;
      const after = boxes[gap]!;
      position = (span(before, axis)[1] + span(after, axis)[0]) / 2;
      const a = crossSpan(before, axis);
      const b = crossSpan(after, axis);
      crossRange = [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
    }
    const score = Math.abs(at - position) + distanceTo(cross, crossRange) * weight;
    if (score < bestScore) {
      bestScore = score;
      best = gap;
    }
  }
  return best;
}

/**
 * 指针是否贴着某个盒子的「边缘带」。
 *
 * 用来区分「插到它旁边」和「放进它里面」：边缘带里算兄弟插入，
 * 中间才算进容器。带子按尺寸的 30% 算，下限 12px，上限 45%
 * （小元素不至于全成了「进容器」，大区块也不至于只有 40px 的一条边：
 * 那样想把最后一整段拖到最前面时，几乎总会落进它前面的区块里）。
 */
export function edgeBand(box: Box, point: { x: number; y: number }, axis: Axis): 'start' | 'end' | null {
  const [lo, hi] = span(box, axis);
  const size = hi - lo;
  const band = Math.min(Math.max(size * 0.3, 12), size * 0.45);
  const at = axis === 'x' ? point.x : point.y;
  if (at <= lo + band) return 'start';
  if (at >= hi - band) return 'end';
  return null;
}

/** 判断同一主轴上，指针是否在盒子中心之后 */
export function afterCenter(box: Box, point: { x: number; y: number }, axis: Axis): boolean {
  const [lo, hi] = span(box, axis);
  return (axis === 'x' ? point.x : point.y) >= (lo + hi) / 2;
}

/** 两个矩形是否相交（指针命中判定用） */
export function containsPoint(box: Box, point: { x: number; y: number }): boolean {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}