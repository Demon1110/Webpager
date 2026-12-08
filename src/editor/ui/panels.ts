/**
 * 左侧面板（对应 GrapesJS `Panels` 模块）。
 *
 * 对照关系：
 * - `editor.Panels.addPanel({ id, buttons, visible })` ↔ `editor.addPanel({ id, label, visible, order })`；
 * - `panel.get('buttons')` / `addButton({ id, label, command, active, togglable })`
 *   ↔ `editor.addPanelButton(panelId, { id, label, command, active, togglable, onClick })`；
 * - `editor.Panels.getButton(panelId, id)` ↔ `editor.getPanelButton(panelId, id)`；
 * - `button.command` 走编辑器命令注册表（`src/editor/core/commands.ts`），
 *   `active` 与 `togglable` 决定按钮的高亮和"再点一次取消"。
 *
 * 内置五块面板：`pages`（页面与图层）、`site`（站点设置）、`library`（片段分类）、
 * `assets`（素材库）、`elements`（任意元素），内容由 app 渲染。
 * 插件可再叠加自己的面板：给 `render` 就自己出 HTML，只给 `buttons` 就按按钮列渲染。
 * 面板属于运行时注册（和插件条目一样，不写进工程文件）。
 */
export interface PanelButton {
  id: string;
  label: string;
  /** 图标字符（可选，渲染在文字前） */
  icon?: string;
  /** 命令 id；点击时 `editor.exec(command)` */
  command?: string;
  /** 没有 command 时的直接回调 */
  onClick?: (editor: unknown) => void;
  /** 初始激活态；有 command 且命令实现了 isActive 时以命令状态为准 */
  active?: boolean;
  /** 缺省 true：激活态下再点一次由命令自己决定 stop / 忽略 */
  togglable?: boolean;
  title?: string;
  attributes?: Record<string, string>;
}

export interface PanelRenderContext {
  editor: unknown;
  t: (key: string) => string;
  escapeHtml: (value: string) => string;
}

export interface RailPanelInput {
  id: string;
  label?: string;
  /** 左侧图标条上的图标（HTML / SVG 字符串）；缺省用序号圆点 */
  icon?: string;
  visible?: boolean;
  order?: number;
  /** 面板自带按钮（GrapesJS 的 `buttons`） */
  buttons?: PanelButton[];
  /** 自定义内容；返回 HTML 字符串或节点 */
  render?: (ctx: PanelRenderContext) => string | HTMLElement;
}

export interface RailPanel extends RailPanelInput {
  label: string;
  visible: boolean;
  order: number;
  builtin: boolean;
  buttons: PanelButton[];
}

const SEED_PANELS: RailPanel[] = [
  {
    id: 'pages',
    label: '页面与图层',
    icon: `<svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></svg>`,
    visible: true,
    order: -10,
    builtin: true,
    buttons: []
  },
  {
    id: 'site',
    label: '站点设置',
    icon: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.7 2.6 4 5.6 4 9s-1.3 6.4-4 9c-2.7-2.6-4-5.6-4-9s1.3-6.4 4-9Z"/></svg>`,
    visible: true,
    order: -5,
    builtin: true,
    buttons: []
  },
  {
    id: 'library',
    label: '片段库',
    icon: `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><rect x="3" y="15" width="7" height="5" rx="1"/><rect x="14" y="15" width="7" height="5" rx="1"/></svg>`,
    visible: true,
    order: 0,
    builtin: true,
    buttons: []
  },
  {
    id: 'assets',
    label: '素材库',
    icon: `<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 4-4 3 3 2-2 4 4"/></svg>`,
    visible: true,
    order: 5,
    builtin: true,
    buttons: []
  },
  {
    id: 'elements',
    label: '任意元素',
    icon: `<svg viewBox="0 0 24 24"><path d="m12 3 3 6 6 1-4.5 4.2 1 6.3L12 17l-5.5 3.5 1-6.3L3 10l6-1z"/></svg>`,
    visible: true,
    order: 10,
    builtin: true,
    buttons: []
  }
];

type PanelListener = (panels: RailPanel[]) => void;

export class PanelManager {
  private panels = new Map<string, RailPanel>();
  private listeners = new Set<PanelListener>();
  private seq = 0;
  private activeId: string | null = 'library';

  constructor(seeds: (Omit<RailPanel, 'builtin'> & { builtin?: boolean })[] = SEED_PANELS) {
    for (const seed of seeds) this.panels.set(seed.id, { ...seed, builtin: seed.builtin ?? true });
  }

  getPanels(): RailPanel[] {
    return [...this.panels.values()].sort((a, b) => a.order - b.order);
  }

  getPanel(id: string): RailPanel | null {
    return this.panels.get(id) ?? null;
  }

  /** 当前显示在内容区的面板：激活项不可见 / 被删时回落到第一块可见面板 */
  getActivePanel(): RailPanel | null {
    const visible = this.getPanels().filter((panel) => panel.visible);
    if (!visible.length) return null;
    const active = this.activeId ? visible.find((panel) => panel.id === this.activeId) : null;
    return active ?? visible[0];
  }

  getActiveId(): string | null {
    return this.getActivePanel()?.id ?? null;
  }

  /** 切换左侧图标条选中的面板；不可见 / 不存在返回 false */
  setActivePanel(id: string): boolean {
    const panel = this.panels.get(id);
    if (!panel || !panel.visible) return false;
    if (this.activeId === id) return true;
    this.activeId = id;
    this.emit();
    return true;
  }

  addPanel(input: RailPanelInput): RailPanel {
    const existing = this.panels.get(input.id);
    const panel: RailPanel = {
      ...(existing ?? {}),
      id: input.id,
      label: input.label ?? existing?.label ?? input.id,
      icon: input.icon ?? existing?.icon,
      visible: input.visible ?? existing?.visible ?? true,
      order: input.order ?? existing?.order ?? 100 + this.seq++,
      builtin: existing?.builtin ?? false,
      buttons: input.buttons ? input.buttons.map((button) => ({ ...button })) : (existing?.buttons ?? []),
      render: input.render ?? existing?.render
    };
    this.panels.set(panel.id, panel);
    if (!this.getActivePanel()) this.activeId = panel.id;
    this.emit();
    return panel;
  }

  removePanel(id: string): boolean {
    const panel = this.panels.get(id);
    if (!panel || panel.builtin) return false;
    this.panels.delete(id);
    if (this.activeId === id) this.activeId = this.getPanels().find((item) => item.visible)?.id ?? null;
    this.emit();
    return true;
  }

  setPanelVisible(id: string, visible: boolean): boolean {
    const panel = this.panels.get(id);
    if (!panel || panel.visible === visible) return !!panel;
    panel.visible = visible;
    if (!panel.visible && this.activeId === id) {
      this.activeId = this.getPanels().find((item) => item.visible)?.id ?? null;
    }
    this.emit();
    return true;
  }

  getButton(panelId: string, buttonId: string): PanelButton | null {
    return this.panels.get(panelId)?.buttons.find((button) => button.id === buttonId) ?? null;
  }

  addButton(panelId: string, button: PanelButton): PanelButton | null {
    const panel = this.panels.get(panelId);
    if (!panel) return null;
    const next = panel.buttons.filter((item) => item.id !== button.id);
    const created = { ...button };
    panel.buttons = [...next, created];
    this.emit();
    return created;
  }

  removeButton(panelId: string, buttonId: string): boolean {
    const panel = this.panels.get(panelId);
    if (!panel) return false;
    const before = panel.buttons.length;
    panel.buttons = panel.buttons.filter((button) => button.id !== buttonId);
    const changed = panel.buttons.length !== before;
    if (changed) this.emit();
    return changed;
  }

  setButtonActive(panelId: string, buttonId: string, active: boolean): boolean {
    const button = this.getButton(panelId, buttonId);
    if (!button) return false;
    if (button.active === active) return true;
    button.active = active;
    this.emit();
    return true;
  }

  onChange(listener: PanelListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const list = this.getPanels();
    for (const listener of this.listeners) listener(list);
  }
}

export const panelManager = new PanelManager();
