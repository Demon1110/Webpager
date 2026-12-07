/**
 * 命令注册表（核心层，无 DOM 依赖）。
 *
 * 参照 GrapesJS 的 `Commands` 模块：插件用 id 注册可执行动作，界面（按钮、快捷键、
 * 插件自己的入口）只依赖 id 调用。命令的异常同样隔离，`run` 返回结果对象而不是抛错。
 *
 * 与 GrapesJS 对齐的两点（v2 补）：
 * - **有状态命令**：`isActive()` + `stop()` + `toggle`，全屏/预览/网格这类开关不用各自维护布尔；
 * - **`defaultOptions`**：给一条命令注入默认参数，调用方每次只传增量，全局策略改一处。
 */
export interface CommandContext<E> {
  editor: E;
  args: unknown;
}

export type CommandEventType = 'run' | 'stop' | 'state';

export interface CommandEvent {
  type: CommandEventType;
  id: string;
  /** 当前是否处于激活态（`run` / `state` 事件给的是 run 之后的状态） */
  active: boolean;
}

export interface CommandDefinition<E> {
  /** 展示名，便于命令面板/调试列出 */
  label?: string;
  run(editor: E, args?: unknown): unknown;
  stop?(editor: E): void;
  /**
   * 开关型命令：`isActive()` 为真时，按 `toggle` 决定再点一次是"关掉"还是"忽略"。
   * 缺省 `toggle: true` —— 这是按钮最直觉的行为。
   */
  isActive?(editor: E): boolean;
  /** 缺省 true：重复 run 视为切换（先 stop 再 run）。设 false 则拒绝重入（GrapesJS 的 `strict`） */
  toggle?: boolean;
}

export interface CommandRunResult<T = unknown> {
  ok: boolean;
  result?: T;
  error?: Error;
  /** 命令不存在 */
  missing?: boolean;
  /** 这次 run 实际是"关掉"（toggle 命中激活态） */
  stopped?: boolean;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export class CommandRegistry<E> {
  private readonly commands = new Map<string, CommandDefinition<E>>();
  private readonly defaults = new Map<string, unknown>();
  private listener: ((event: CommandEvent) => void) | null = null;

  /** 订阅命令状态变化（界面据此切按钮高亮），返回取消订阅 */
  onEvent(listener: (event: CommandEvent) => void): () => void {
    this.listener = listener;
    return () => {
      if (this.listener === listener) this.listener = null;
    };
  }

  /** 注册命令；默认不覆盖同名命令（插件冲突时保留先注册者，并打一条告警） */
  register(id: string, definition: CommandDefinition<E>, options: { override?: boolean } = {}): boolean {
    const key = id.trim();
    if (!key) throw new Error('命令 id 不能为空');
    if (this.commands.has(key) && !options.override) {
      console.warn(`[webpager] 命令 ${key} 已注册，保留先注册者；需要替换请传 { override: true }`);
      return false;
    }
    this.commands.set(key, definition);
    return true;
  }

  unregister(id: string): boolean {
    return this.commands.delete(id);
  }

  has(id: string): boolean {
    return this.commands.has(id);
  }

  get(id: string): CommandDefinition<E> | undefined {
    return this.commands.get(id);
  }

  list(): { id: string; label?: string }[] {
    return [...this.commands.entries()].map(([id, definition]) => ({ id, label: definition.label }));
  }

  /** 各命令当前激活态（界面渲染按钮高亮时用） */
  states(editor: E): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const id of this.commands.keys()) out[id] = this.isActive(id, editor);
    return out;
  }

  /** 给命令注入默认参数（与本次调用参数深合并） */
  setDefaultOptions(id: string, options: unknown): void {
    this.defaults.set(id.trim(), options);
  }

  private argsFor(id: string, args: unknown): unknown {
    const base = this.defaults.get(id);
    if (base === undefined) return args;
    if (!isPlainObject(base) || !isPlainObject(args)) return args ?? base;
    return { ...base, ...args };
  }

  /** 当前是否激活态（命令不存在 / 没实现 isActive 时为 false） */
  isActive(id: string, editor: E): boolean {
    const command = this.commands.get(id);
    if (!command?.isActive) return false;
    try {
      return Boolean(command.isActive(editor));
    } catch {
      return false;
    }
  }

  run(id: string, editor: E, args?: unknown): CommandRunResult {
    const command = this.commands.get(id);
    if (!command) return { ok: false, missing: true, error: new Error(`未注册的命令：${id}`) };
    try {
      const active = this.isActive(id, editor);
      if (active && command.toggle !== false) {
        command.stop?.(editor);
        this.emit({ type: 'stop', id, active: false });
        return { ok: true, stopped: true };
      }
      if (active && command.toggle === false) {
        this.emit({ type: 'state', id, active: true });
        return { ok: true, result: undefined };
      }
      const result = command.run(editor, this.argsFor(id, args));
      this.emit({ type: 'run', id, active: this.isActive(id, editor) });
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }

  stop(id: string, editor: E): boolean {
    const command = this.commands.get(id);
    if (!command?.stop) return false;
    try {
      command.stop(editor);
      this.emit({ type: 'stop', id, active: false });
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    this.commands.clear();
    this.defaults.clear();
  }

  private emit(event: CommandEvent): void {
    this.listener?.(event);
  }
}
