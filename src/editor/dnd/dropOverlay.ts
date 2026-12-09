/**
 * 拖拽的浮层：跟随光标的 ghost、容器高亮框 + 标签、插入线。
 *
 * 拆出来的理由和 `dropGeometry` 一样：控制器负责「算落点、收事件」，
 * 这里只负责「把落点画出来」。三件元素在一次拖拽里只创建一次，之后只改
 * `style`——旧实现每个 `pointermove` 都 `remove()` + `createElement()`，
 * 过渡动画挂不住，快速拖动时肉眼可见地闪。
 */
import type { Axis, Box } from './dropGeometry';

export interface DropFrame {
  /** 高亮框（viewport 坐标）：落点所在的容器 */
  halo: Box | null;
  /** 插入线：`axis` 决定方向，`pos` 是主轴坐标，`from`/`to` 是横向起止 */
  line: { axis: Axis; pos: number; from: number; to: number } | null;
  label: string;
}

const INDICATOR_ID = '__wp_drop_indicator';

export class DropOverlay {
  private ghost: HTMLElement | null = null;
  private halo: HTMLElement | null = null;
  private tag: HTMLElement | null = null;
  private line: HTMLElement | null = null;

  constructor(private readonly layer: () => HTMLElement) {}

  get mounted(): boolean {
    return !!this.ghost;
  }

  mount(label: string, icon?: string): void {
    if (this.ghost) return;
    const ghost = document.createElement('div');
    ghost.className = 'wp-drag-ghost';
    const glyph = document.createElement('span');
    glyph.className = 'wp-drag-ghost-ico';
    // `icon` 只接受标记片段；传进来的是 URL / data URI 时宁可不画，否则 ghost 里会显示一长串编码
    glyph.innerHTML = icon && icon.trimStart().startsWith('<') ? icon : '';
    const body = document.createElement('span');
    body.className = 'wp-drag-ghost-body';
    const name = document.createElement('span');
    name.className = 'wp-drag-ghost-name';
    name.textContent = label;
    const hint = document.createElement('span');
    hint.className = 'wp-drag-ghost-hint';
    hint.textContent = 'Esc 取消';
    body.append(name, hint);
    ghost.append(glyph, body);

    const halo = document.createElement('div');
    halo.className = 'wp-drop-halo';
    const tag = document.createElement('span');
    tag.className = 'wp-drop-tag';
    halo.append(tag);

    const line = document.createElement('div');
    line.id = INDICATOR_ID;
    line.className = 'wp-drop-line';
    const start = document.createElement('span');
    start.className = 'wp-drop-dot';
    const end = document.createElement('span');
    end.className = 'wp-drop-dot wp-drop-dot--end';
    line.append(start, end);

    this.layer().append(ghost, halo, line);
    this.ghost = ghost;
    this.halo = halo;
    this.tag = tag;
    this.line = line;
  }

  /** 跟随光标（`pointer-events: none`，所以不会挡住 `elementFromPoint`） */
  follow(x: number, y: number): void {
    if (!this.ghost) return;
    this.ghost.style.transform = `translate3d(${x + 14}px, ${y + 12}px, 0)`;
  }

  /** `false` 时 ghost 转红：没有合法落点，比只隐藏插入线更早给出反馈 */
  setValid(valid: boolean): void {
    if (this.ghost) this.ghost.dataset.valid = String(valid);
  }

  update(frame: DropFrame): void {
    if (!this.ghost || !this.halo || !this.line) return;
    const { halo, line, label } = frame;
    this.setValid(!!halo);
    this.halo.style.display = halo ? 'block' : 'none';
    this.line.style.display = line ? 'block' : 'none';
    if (!halo || !line) return;

    this.halo.style.cssText = `left:${halo.left}px;top:${halo.top}px;width:${halo.right - halo.left}px;height:${halo.bottom - halo.top}px;display:block`;
    if (this.tag) this.tag.textContent = label;

    // 线宽 3px，落点要压在缝隙正中而不是从缝隙往下长
    if (line.axis === 'y') {
      this.line.dataset.axis = 'y';
      this.line.style.cssText = `left:${line.from}px;width:${Math.max(0, line.to - line.from)}px;top:${line.pos - 1.5}px;display:block`;
    } else {
      this.line.dataset.axis = 'x';
      this.line.style.cssText = `top:${line.from}px;height:${Math.max(0, line.to - line.from)}px;left:${line.pos - 1.5}px;display:block`;
    }
  }

  dispose(): void {
    this.ghost?.remove();
    this.halo?.remove();
    this.line?.remove();
    this.ghost = null;
    this.halo = null;
    this.tag = null;
    this.line = null;
  }
}