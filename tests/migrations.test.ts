/**
 * schema 迁移器：链完整性、任意版本起步、高版本拒绝，以及走 `importProject` 的真实路径。
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../src/editor/model/project';
import {
    assertMigrationChain,
    CURRENT_VERSION,
    migrateProject,
    MIGRATIONS,
    SchemaMigrationError,
    type Migration
} from '../src/editor/storage/migrations';
import { importProject, serializeProject } from '../src/editor/storage/projectIO';

/** 假的迁移链：v1 → v2（加 site.lang）→ v3（改名 title 后缀），只用来验算法 */
const FAKE: Migration[] = [
  {
    from: 1,
    to: 2,
    description: '补 site 默认值',
    migrate: (project) => ({ ...project, site: { ...(project.site ?? {}), lang: 'zh-CN' } as never })
  },
  {
    from: 2,
    to: 3,
    description: '标题加后缀',
    migrate: (project) => ({ ...project, name: `${project.name} (v3)` })
  }
];

describe('迁移链自检', () => {
  it('空链 + 当前版本 1 合法', () => {
    expect(() => assertMigrationChain(MIGRATIONS, CURRENT_VERSION)).not.toThrow();
    expect(MIGRATIONS).toHaveLength(0);
  });

  it('连续链合法', () => {
    expect(() => assertMigrationChain(FAKE, 3)).not.toThrow();
  });

  it('缺环 / 跳号 / 超版本都报错', () => {
    expect(() => assertMigrationChain([FAKE[1]], 3)).toThrow(SchemaMigrationError);
    expect(() =>
      assertMigrationChain([{ ...FAKE[0], to: 3 }, FAKE[1]] as Migration[], 3)
    ).toThrow(/不连续/);
    expect(() => assertMigrationChain([{ ...FAKE[0], to: 2 }], 1)).toThrow(/超过/);
  });
});

describe('migrateProject', () => {
  it('同版本原样返回（同一个对象，不做无谓克隆）', () => {
    const project = createEmptyProject('same');
    expect(migrateProject(project)).toBe(project);
  });

  it('从 v1 一路迁到 v3', () => {
    const project = createEmptyProject('old');
    project.schemaVersion = 1;
    const migrated = migrateProject(project, 3, FAKE);
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.name).toBe('old (v3)');
    expect((migrated.site as { lang?: string }).lang).toBe('zh-CN');
    // 纯函数：不改入参
    expect(project.schemaVersion).toBe(1);
    expect(project.name).toBe('old');
  });

  it('没有 schemaVersion 的旧存档按 v1 处理', () => {
    const project = createEmptyProject('legacy');
    delete (project as { schemaVersion?: number }).schemaVersion;
    expect(migrateProject(project, 1).schemaVersion).toBe(1);
  });

  it('高版本明确拒绝，不做「尽力打开」', () => {
    const project = createEmptyProject('future');
    project.schemaVersion = 9;
    expect(() => migrateProject(project, 3, FAKE)).toThrow(/高于当前编辑器/);
  });

  it('链上缺环时报 E-SCHEMA-GAP', () => {
    const project = createEmptyProject('gap');
    project.schemaVersion = 1;
    expect(() => migrateProject(project, 3, [FAKE[0]])).toThrow(/缺少 v2 → v3/);
  });
});

describe('importProject 走迁移器', () => {
  it('正常 v1 存档照常打开', () => {
    const project = createEmptyProject('ok');
    const result = importProject(serializeProject(project));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.project.schemaVersion).toBe(CURRENT_VERSION);
  });

  it('来自未来版本的存档被拒，错误码是 E-SCHEMA-NEWER', () => {
    const project = createEmptyProject('future');
    project.schemaVersion = 99;
    const result = importProject(serializeProject(project));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('E-SCHEMA-NEWER');
      expect(result.message).toContain('v99');
    }
  });
});