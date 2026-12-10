/**
 * 命令门面（对应 GrapesJS `Commands`）。
 *
 * 核心 `CommandRegistry` 是纯注册表；这层把 `editor` 绑进去，插件只需
 * `editor.Commands.run('node:delete')`，不用再自己传 editor。
 */
import type { CommandDefinition, CommandEvent, CommandRegistry, CommandRunResult } from '../core/commands';
import type { CommandsApi } from './contracts';

export interface CommandsHost<E> {
  registry: CommandRegistry<E>;
  editor: E;
}

export class CommandFacade<E> implements CommandsApi<E> {
  constructor(private readonly host: CommandsHost<E>) {}

  has(id: string): boolean {
    return this.host.registry.has(id);
  }

  get(id: string): CommandDefinition<E> | undefined {
    return this.host.registry.get(id);
  }

  getAll(): { id: string; label?: string }[] {
    return this.host.registry.list();
  }

  add(id: string, definition: CommandDefinition<E>, options: { override?: boolean } = {}): boolean {
    return this.host.registry.register(id, definition, options);
  }

  remove(id: string): boolean {
    return this.host.registry.unregister(id);
  }

  run(id: string, args?: unknown): CommandRunResult {
    return this.host.registry.run(id, this.host.editor, args);
  }

  stop(id: string): boolean {
    return this.host.registry.stop(id, this.host.editor);
  }

  isActive(id: string): boolean {
    return this.host.registry.isActive(id, this.host.editor);
  }

  states(): Record<string, boolean> {
    return this.host.registry.states(this.host.editor);
  }

  setDefaultOptions(id: string, options: unknown): void {
    this.host.registry.setDefaultOptions(id, options);
  }

  onEvent(listener: (event: CommandEvent) => void): () => void {
    return this.host.registry.onEvent(listener);
  }
}
