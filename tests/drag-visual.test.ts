/**
 * 拖拽视觉反馈：拖动阈值、跟随光标 ghost、落点容器高亮与插入线。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DragController } from '../src/editor/dnd/dragController';
import { createElementNode } from '../src/editor/model/project';

const controllers: DragController[] = [];

function mountTarget() {
  const hit = document.createElement('div');
  hit.dataset.wpId = 'n1';
  hit.innerHTML = '<span data-wp-id="n2"></span>';
  document.body.append(hit);
  Object.defineProperty(hit, 'getBoundingClientRect', {
    value: () => ({ left: 100, top: 100, width: 300, height: 80, right: 400, bottom: 180, x: 100, y: 100, toJSON: () => ({}) })
  });
  // jsdom 没有 elementFromPoint：固定返回目标节点，模拟指针落在 n1 上
  Object.defineProperty(document, 'elementFromPoint', { value: () => hit, configurable: true });
  return hit;
}

function makeController(onDrop = vi.fn()) {
  const hit = mountTarget();
  const node = createElementNode('div');
  node.id = 'n1';
  const controller = new DragController({
    canvas: document.body,
    groupOf: () => 'inline',
    pathOf: () => ['root', 'n1'],
    findNode: (id) => (id === 'n1' ? node : null),
    rootInfo: () => ({ id: 'root', count: 1 }),
    onDrop
  });
  controllers.push(controller);
  return { controller, hit, onDrop };
}

function pointer(type: string, x: number, y: number): PointerEvent {
  return new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }) as unknown as PointerEvent;
}

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose();
  document.body.innerHTML = '';
  document.body.classList.remove('wp-is-dragging');
});

describe('DragController 视觉反馈', () => {
  it('移动超过阈值才进入拖拽态：ghost、轨迹、容器高亮、插入线都出现', () => {
    const { controller } = makeController();
    controller.start(pointer('pointerdown', 10, 10), { kind: 'fragment', fragmentId: 'f', label: '两栏', icon: '<svg></svg>' });
    expect(document.body.classList.contains('wp-is-dragging')).toBe(false);
    window.dispatchEvent(pointer('pointermove', 40, 40));
    expect(document.body.classList.contains('wp-is-dragging')).toBe(true);
    expect(document.querySelector('.wp-drag-ghost')?.textContent).toContain('两栏');
    expect(document.querySelector('.wp-drag-trail')).not.toBeNull();
    const halo = document.querySelector<HTMLElement>('.wp-drop-highlight');
    expect(halo).not.toBeNull();
    expect(halo!.querySelector('.wp-drop-tag')?.textContent).toBe('div');
    expect(document.querySelector('.wp-drop-line')).not.toBeNull();
    expect(document.querySelectorAll('.wp-drop-dot')).toHaveLength(2);
  });

  it('松手清理所有浮层并触发一次 drop；小幅移动按点击处理', () => {
    const { controller, onDrop } = makeController();
    controller.start(pointer('pointerdown', 10, 10), { kind: 'fragment', fragmentId: 'f', label: '两栏' });
    window.dispatchEvent(pointer('pointermove', 11, 11));
    window.dispatchEvent(pointer('pointerup', 11, 11));
    expect(onDrop).not.toHaveBeenCalled();
    expect(document.querySelector('.wp-drag-ghost')).toBeNull();

    controller.start(pointer('pointerdown', 10, 10), { kind: 'fragment', fragmentId: 'f', label: '两栏' });
    window.dispatchEvent(pointer('pointermove', 200, 120));
    expect(document.querySelector('.wp-drop-highlight')).not.toBeNull();
    window.dispatchEvent(pointer('pointerup', 200, 120));
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(document.body.classList.contains('wp-is-dragging')).toBe(false);
    expect(document.querySelector('.wp-drag-ghost')).toBeNull();
    expect(document.querySelector('.wp-drop-highlight')).toBeNull();
    expect(document.querySelector('.wp-drop-line')).toBeNull();
  });
});
