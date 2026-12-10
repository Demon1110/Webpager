/**
 * 落点几何：主轴判断、缝隙距离、边缘带。
 *
 * 这些函数是拖拽里唯一有算法的部分，用假矩形就能覆盖横向网格、纵向堆叠和
 * 「边缘 = 兄弟 / 中间 = 进容器」的分界，不必开浏览器。
 */
import { describe, expect, it } from 'vitest';
import { afterCenter, containsPoint, detectAxis, edgeBand, nearestGap, type Box } from '../src/editor/dnd/dropGeometry';

const box = (id: string, left: number, top: number, right: number, bottom: number): Box => ({ id, left, top, right, bottom });

/** 三卡横排：每张 200×120，间距 20 */
const row = [box('a', 0, 0, 200, 120), box('b', 220, 0, 420, 120), box('c', 440, 0, 640, 120)];
/** 三段纵排：每段 600×100 */
const column = [box('a', 0, 0, 600, 100), box('b', 0, 120, 600, 220), box('c', 0, 240, 600, 340)];

describe('detectAxis', () => {
  it('同一行错开 → 横向', () => {
    expect(detectAxis(row)).toBe('x');
  });

  it('同一列错开 → 纵向', () => {
    expect(detectAxis(column)).toBe('y');
  });

  it('不足两个子元素时按纵向处理（单列是默认排版）', () => {
    expect(detectAxis([])).toBe('y');
    expect(detectAxis([row[0]!])).toBe('y');
  });

  it('两行三列的网格（换行不算证据）仍判为横向', () => {
    const grid = [
      box('a', 0, 0, 100, 100),
      box('b', 110, 0, 210, 100),
      box('c', 220, 0, 320, 100),
      box('d', 0, 110, 100, 210),
      box('e', 110, 110, 210, 210),
      box('f', 220, 110, 320, 210)
    ];
    expect(detectAxis(grid)).toBe('x');
  });
});

describe('nearestGap', () => {
  it('横向：指针在两张卡之间 → 中间那条缝', () => {
    expect(nearestGap(row, { x: 210, y: 60 })).toBe(1);
    expect(nearestGap(row, { x: 430, y: 60 })).toBe(2);
  });

  it('横向：指针在最左 / 最右外沿 → 首缝 / 末缝', () => {
    expect(nearestGap(row, { x: 10, y: 60 })).toBe(0);
    expect(nearestGap(row, { x: 630, y: 60 })).toBe(3);
  });

  it('横向布局下只改 Y 不改 X：下标不动（旧实现按 clientY 判中线，这里恒为 0）', () => {
    const at = nearestGap(row, { x: 430, y: 60 });
    expect(nearestGap(row, { x: 430, y: 400 })).toBe(at);
  });

  it('纵向：指针在第二段中间 → 第二缝之前', () => {
    expect(nearestGap(column, { x: 300, y: 20 })).toBe(0);
    expect(nearestGap(column, { x: 300, y: 170 })).toBe(1);
    expect(nearestGap(column, { x: 300, y: 330 })).toBe(3);
  });

  it('空容器没有缝可言，返回 0', () => {
    expect(nearestGap([], { x: 0, y: 0 })).toBe(0);
  });
});

describe('edgeBand', () => {
  it('大盒子的边缘带按 30% 算、最多 45%', () => {
    const big = box('a', 0, 0, 600, 600);
    expect(edgeBand(big, { x: 20, y: 20 }, 'y')).toBe('start');
    expect(edgeBand(big, { x: 20, y: 580 }, 'y')).toBe('end');
    expect(edgeBand(big, { x: 20, y: 300 }, 'y')).toBeNull();
    // 300px 高的盒子边缘带 90px：45px 处算「插到它前面」，中间仍留给「进容器」
    expect(edgeBand(box('a', 0, 0, 300, 300), { x: 0, y: 45 }, 'y')).toBe('start');
    expect(edgeBand(box('a', 0, 0, 300, 300), { x: 0, y: 150 }, 'y')).toBeNull();
  });

  it('小盒子的边缘带抬到 12px，中间仍留出「进容器」区间', () => {
    const small = box('a', 0, 0, 40, 40);
    expect(edgeBand(small, { x: 0, y: 5 }, 'y')).toBe('start');
    expect(edgeBand(small, { x: 0, y: 20 }, 'y')).toBeNull();
    expect(edgeBand(small, { x: 0, y: 38 }, 'y')).toBe('end');
  });

  it('横向容器按 X 判边', () => {
    expect(edgeBand(row[1]!, { x: 230, y: 60 }, 'x')).toBe('start');
    expect(edgeBand(row[1]!, { x: 320, y: 60 }, 'x')).toBeNull();
    expect(edgeBand(row[1]!, { x: 410, y: 60 }, 'x')).toBe('end');
  });
});

describe('afterCenter / containsPoint', () => {
  it('过了中线才算「插到后面」', () => {
    expect(afterCenter(column[0]!, { x: 0, y: 40 }, 'y')).toBe(false);
    expect(afterCenter(column[0]!, { x: 0, y: 60 }, 'y')).toBe(true);
  });

  it('矩形内判定含边界', () => {
    expect(containsPoint(row[0]!, { x: 0, y: 0 })).toBe(true);
    expect(containsPoint(row[0]!, { x: 200, y: 120 })).toBe(true);
    expect(containsPoint(row[0]!, { x: 201, y: 60 })).toBe(false);
  });
});