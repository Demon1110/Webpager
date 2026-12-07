/**
 * 命令注册表（核心层，无 DOM 依赖）。
 *
 * 参照 GrapesJS 的 `Commands` 模块：插件用 id 注册可执行动作，界面（按钮、快捷键、
 * 插件自己的入口）只依赖 id 调用。命令的异常同样隔离，`run` 返回结果对象而不是抛错。
 */
export interface CommandContext<E> {
  editor: E;
  args: unknown;
}

export interface CommandDefinition<E> {
  /** 展示名，便于命令面板/调试列出 */
  label?: string;
  run(editor: E, args?: unknown): unknown;
  stop?(editor: E): void;
}

export interface CommandRunResult<T = unknown> {
  ok: boolean;
  result?: T;
  error?: Error;
  /** 命令不存在 */
  missing?: boolean;
}

export class CommandRegistry<E> {
  private readonly commands = new Map<string, CommandDefinition<E>>();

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

  run(id: string, editor: E, args?: unknown): CommandRunResult {
    const command = this.commands.get(id);
    if (!command) return { ok: false, missing: true, error: new Error(`未注册的命令：${id}`) };
    try {
      return { ok: true, result: command.run(editor, args) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
  }

  stop(id: string, editor: E): boolean {
    const command = this.commands.get(id);
    if (!command?.stop) return false;
    try {
      command.stop(editor);
      return true;
    } catch {
      return false;
    }
  }

  clear(): void {
    this.commands.clear();
  }
}
