/**
 * 快捷键注册表（核心层，无 DOM 依赖，只吃 `KeyboardEvent` 字段）。
 *
 * 参照 GrapesJS 的 `Keymaps`：`add(id, keys, handler, { force, prevent })`，
 * keys 支持 `'⌘+z, ctrl+z'` 多绑定，handler **可以是命令 id 字符串**（自动走 `runCommand`）；
 * 触发前统一检查"焦点是不是在输入框里"，插件不必各写一遍。
 *
 * 支持的写法：`mod`（mac 上 meta、其它平台 ctrl）、`ctrl` / `meta` / `alt` / `shift`、
 * `⌘` `⇧` `⌥` `⌃` 等符号，以及 `esc` / `del` / `space` 等别名。
 */

export type KeyHandler<E> = string | ((editor: E, event: KeyboardEvent) => void);

export interface KeyBinding<E> {
  id: string;
  /** 归一化后的组合名，如 `ctrl+shift+z` */
  combos: string[];
  handler: KeyHandler<E>;
  /** 在输入框/文本域里也触发（默认不触发，避免抢用户打字） */
  force?: boolean;
  /** 命中后 `preventDefault`（默认 true） */
  prevent?: boolean;
  label?: string;
}

const ALIASES: Record<string, string> = {
  '⌘': 'meta',
  cmd: 'meta',
  command: 'meta',
  meta: 'meta',
  '⌃': 'ctrl',
  ctrl: 'ctrl',
  control: 'ctrl',
  '⌥': 'alt',
  alt: 'alt',
  option: 'alt',
  '⇧': 'shift',
  shift: 'shift',
  esc: 'escape',
  escape: 'escape',
  del: 'delete',
  delete: 'delete',
  space: 'space',
  spacebar: 'space'
};

const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** 把 `'⌘+Shift+Z'` 归一成 `meta+shift+z`；`mod` 展开成当前平台的主修饰键 */
export function normalizeCombo(raw: string): string {
  const parts = raw
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    const mapped = ALIASES[part] ?? part;
    out.push(mapped === 'mod' ? (isMac() ? 'meta' : 'ctrl') : mapped);
  }
  // 修饰键在前、主键在后，保证同义写法归一后字符串一致
  const mods = out.filter((part) => ['ctrl', 'meta', 'alt', 'shift'].includes(part));
  const keys = out.filter((part) => !['ctrl', 'meta', 'alt', 'shift'].includes(part));
  const order = ['ctrl', 'meta', 'alt', 'shift'].filter((mod) => mods.includes(mod));
  return [...order, ...keys.slice(-1)].join('+');
}

/** 从事件算出组合名，与 `normalizeCombo` 同一套规则 */
export function comboOf(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string {
  const raw: string[] = [];
  if (event.ctrlKey) raw.push('ctrl');
  if (event.metaKey) raw.push('meta');
  if (event.altKey) raw.push('alt');
  if (event.shiftKey) raw.push('shift');
  const key = event.key === ' ' ? 'space' : event.key.toLowerCase();
  raw.push(ALIASES[key] ?? key);
  return normalizeCombo(raw.join('+'));
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return Boolean(el.isContentEditable);
}

export interface KeymapMatch<E> {
  binding: KeyBinding<E>;
  event: KeyboardEvent;
}

export class KeymapRegistry<E> {
  private readonly bindings: KeyBinding<E>[] = [];

  /** 注册一组绑定；同一个 id 再次注册会替换旧绑定（插件重载时不会叠出两份） */
  register(
    id: string,
    keys: string | string[],
    handler: KeyHandler<E>,
    options: { force?: boolean; prevent?: boolean; label?: string } = {}
  ): () => void {
    const key = id.trim();
    if (!key) throw new Error('快捷键 id 不能为空');
    if (!keys || (Array.isArray(keys) && !keys.length)) throw new Error(`快捷键 ${key} 没有绑定任何组合`);
    const combos = (Array.isArray(keys) ? keys : keys.split(',')).map(normalizeCombo).filter(Boolean);
    if (!combos.length) throw new Error(`快捷键 ${key} 的组合解析为空`);
    const binding: KeyBinding<E> = {
      id: key,
      combos,
      handler,
      force: options.force ?? false,
      prevent: options.prevent ?? true,
      label: options.label
    };
    this.remove(key);
    // 组合冲突不阻止注册（后注册者优先），但要在控制台留痕，插件覆盖内置时能查到原因
    for (const other of this.bindings) {
      const clash = other.combos.filter((combo) => combos.includes(combo));
      if (clash.length) console.warn(`[webpager] 快捷键冲突：${key} 覆盖 ${other.id} 的 ${clash.join(', ')}（后注册者优先）`);
    }
    this.bindings.push(binding);
    return () => this.remove(key);
  }

  /** GrapesJS `Keymaps.add` 的别名 */
  add(
    id: string,
    keys: string | string[],
    handler: KeyHandler<E>,
    options: { force?: boolean; prevent?: boolean; label?: string } = {}
  ): () => void {
    return this.register(id, keys, handler, options);
  }

  /** 改绑定（不存在则新增）：keys / handler / force / prevent 都可单独换 */
  update(
    id: string,
    patch: { keys?: string | string[]; handler?: KeyHandler<E>; force?: boolean; prevent?: boolean; label?: string }
  ): boolean {
    const current = this.get(id);
    if (!current) {
      if (!patch.keys || !patch.handler) return false;
      this.register(id, patch.keys, patch.handler, patch);
      return true;
    }
    if (!patch.keys && !patch.handler && patch.force === undefined && patch.prevent === undefined) return false;
    this.remove(id);
    this.register(
      id,
      patch.keys ?? current.combos,
      patch.handler ?? current.handler,
      {
        force: patch.force ?? current.force,
        prevent: patch.prevent ?? current.prevent,
        label: patch.label ?? current.label
      }
    );
    return true;
  }

  remove(id: string): boolean {
    const index = this.bindings.findIndex((binding) => binding.id === id);
    if (index < 0) return false;
    this.bindings.splice(index, 1);
    return true;
  }

  removeAll(): void {
    this.clear();
  }

  get(id: string): KeyBinding<E> | null {
    return this.bindings.find((binding) => binding.id === id) ?? null;
  }

  has(id: string): boolean {
    return Boolean(this.get(id));
  }

  list(): KeyBinding<E>[] {
    return [...this.bindings];
  }

  /** GrapesJS `Keymaps.getAll` 的别名 */
  getAll(): KeyBinding<E>[] {
    return this.list();
  }

  clear(): void {
    this.bindings.length = 0;
  }

  /** 找一个命中的绑定（后注册的优先，便于插件覆盖内置） */
  match(event: KeyboardEvent): KeyBinding<E> | null {
    const combo = comboOf(event);
    for (let i = this.bindings.length - 1; i >= 0; i -= 1) {
      const binding = this.bindings[i];
      if (!binding.combos.includes(combo)) continue;
      if (!binding.force && isEditableTarget(event.target)) continue;
      return binding;
    }
    return null;
  }

  /**
   * 处理一次键盘事件：命中则执行（字符串 handler 当命令 id 交给 `runCommand`）。
   * @returns 是否命中（界面据此决定要不要继续冒泡处理）
   */
  handle(
    event: KeyboardEvent,
    editor: E,
    runCommand: (id: string) => unknown = () => undefined
  ): KeymapMatch<E> | null {
    const binding = this.match(event);
    if (!binding) return null;
    if (binding.prevent) event.preventDefault();
    event.stopPropagation?.();
    if (typeof binding.handler === 'string') runCommand(binding.handler);
    else binding.handler(editor, event);
    return { binding, event };
  }
}
