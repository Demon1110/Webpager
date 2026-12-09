/**
 * schema 迁移器（P10）。
 *
 * 现状：`CURRENT_SCHEMA_VERSION = 1`，任何 `schemaVersion !== 1` 的工程一律拒绝打开。
 * 这在只有 v1 时没问题，但一旦 v2 上线，用户手里的旧存档就全打不开了——
 * 而这正是「存档」最不能接受的行为。
 *
 * 这里把「版本 → 版本」的转换做成**迁移链**：
 *
 *   v1 --migrate1to2--> v2 --migrate2to3--> v3(当前)
 *
 * - 每个迁移是纯函数 `(project) => project`，不吃 DOM、不碰存储，好测；
 * - 从**任意**已知版本出发，按顺序把链走完即到当前版本；
 * - 遇到比当前更高的版本（用户用新版本存过档、又回到旧编辑器）**明确拒绝**，
 *   不要「尽力打开」——多半会丢字段。
 *
 * 注意：这里只管**结构**迁移。字段级校验仍然由 `projectIO.importProject` 负责，
 * 迁移后的对象还要再过一遍校验，不能因为「是迁移来的」就放行。
 */
import type { Project } from '../model/types';

export interface Migration {
  /** 从哪个版本出发 */
  from: number;
  /** 迁移到哪个版本（必须 === from + 1，链才连续） */
  to: number;
  /** 一句话说明改了什么，出问题时能出现在错误信息里 */
  description: string;
  /** 纯函数迁移：不改入参，返回新对象 */
  migrate(project: Project): Project;
}

export class SchemaMigrationError extends Error {
  constructor(
    readonly code: 'E-SCHEMA-NEWER' | 'E-SCHEMA-GAP' | 'E-SCHEMA-BROKEN',
    message: string
  ) {
    super(message);
    this.name = 'SchemaMigrationError';
  }
}

/** 迁移链登记表。将来发 v2 时在这里加一条 `{ from: 1, to: 2, ... }` 即可。 */
export const MIGRATIONS: readonly Migration[] = [];

/**
 * 把任意版本的工程迁到 `target`（默认当前版本）。
 *
 * - 已经是目标版本：原样返回（不克隆，调用方本来就握着新解析出来的对象）；
 * - 版本高于目标：抛 `E-SCHEMA-NEWER`；
 * - 链上缺环：抛 `E-SCHEMA-GAP`（说明有人加了 from/to 不连续的一条）。
 */
export function migrateProject(
  project: Project,
  target: number = CURRENT_VERSION,
  migrations: readonly Migration[] = MIGRATIONS
): Project {
  const version = typeof project.schemaVersion === 'number' ? project.schemaVersion : 1;
  if (version === target) {
    // 已经是目标版本：字段齐全就原样返回；缺 schemaVersion 的旧存档补上，避免下游拿到 undefined
    return project.schemaVersion === target ? project : { ...project, schemaVersion: target };
  }
  if (version > target) {
    throw new SchemaMigrationError(
      'E-SCHEMA-NEWER',
      `工程版本 v${version} 高于当前编辑器支持的 v${target}，请升级编辑器后再打开`
    );
  }

  let current = project;
  let at = version;
  while (at < target) {
    const step = migrations.find((migration) => migration.from === at);
    if (!step) {
      throw new SchemaMigrationError('E-SCHEMA-GAP', `缺少 v${at} → v${at + 1} 的迁移步骤`);
    }
    if (step.to !== at + 1) {
      throw new SchemaMigrationError('E-SCHEMA-BROKEN', `迁移步骤 v${at} 的 to 不是 ${at + 1}`);
    }
    current = { ...step.migrate(current), schemaVersion: step.to };
    at = step.to;
  }
  return current;
}

/** 版本常量放在这里，避免 `projectIO` 与迁移器互相 import 形成环 */
export const CURRENT_VERSION = 1;

/**
 * 迁移链自检：所有步骤的 from/to 连续、无重复、不超过当前版本。
 * 供测试与构建期检查调用（迁移链是手写的，很容易写错一条）。
 */
export function assertMigrationChain(migrations: readonly Migration[] = MIGRATIONS, target = CURRENT_VERSION): void {
  const seen = new Set<number>();
  for (const migration of migrations) {
    if (seen.has(migration.from)) throw new SchemaMigrationError('E-SCHEMA-BROKEN', `v${migration.from} 有重复迁移`);
    seen.add(migration.from);
    if (migration.to !== migration.from + 1) {
      throw new SchemaMigrationError('E-SCHEMA-BROKEN', `v${migration.from} → v${migration.to} 不连续`);
    }
    if (migration.to > target) {
      throw new SchemaMigrationError('E-SCHEMA-BROKEN', `v${migration.to} 超过了当前版本 v${target}`);
    }
  }
  // 从 1 到 target-1 每一档都必须有步骤（target=1 时链为空，合法）
  for (let version = 1; version < target; version += 1) {
    if (!seen.has(version)) throw new SchemaMigrationError('E-SCHEMA-GAP', `缺少 v${version} → v${version + 1} 的迁移步骤`);
  }
}