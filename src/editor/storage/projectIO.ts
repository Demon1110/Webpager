/**
 * 工程 JSON 导入导出（§9.1）：同一结构、同一字段名，后缀 `.wp.json`。
 * 任一步失败都拒绝打开，不覆盖当前工程。
 */
import { isValidSelector } from '../model/styleSheet';
import type { Project } from '../model/types';
import { isKnownCssProp, isValidCssValue } from '../style/cssProps';
import { NODE_LIMIT, normalizePath, PROJECT_SIZE_BLOCK } from '../validate/validators';
import { CURRENT_VERSION, migrateProject, SchemaMigrationError } from './migrations';

/** 样式集只接受"安全选择器 + 已知属性 + 合法值"，挡住 CSS 注入 */
function isValidRuleList(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.every((rule) => {
    if (!rule || typeof rule !== 'object') return false;
    const candidate = rule as { selector?: unknown; decls?: unknown };
    if (typeof candidate.selector !== 'string' || !isValidSelector(candidate.selector)) return false;
    if (!candidate.decls || typeof candidate.decls !== 'object') return false;
    return Object.entries(candidate.decls as Record<string, unknown>).every(
      ([prop, val]) => typeof val === 'string' && isKnownCssProp(prop) && isValidCssValue(prop, val)
    );
  });
}

/** 当前工程结构版本；真正的迁移逻辑在 `storage/migrations.ts` */
export const CURRENT_SCHEMA_VERSION = CURRENT_VERSION;

export type ImportResult =
  | { ok: true; project: Project }
  | { ok: false; code: string; message: string };

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}

function countNodes(node: unknown): number {
  if (!node || typeof node !== 'object') return 0;
  const record = node as { children?: unknown[] | null; slots?: Record<string, unknown[]> };
  let total = 1;
  if (Array.isArray(record.children)) for (const child of record.children) total += countNodes(child);
  if (record.slots) for (const list of Object.values(record.slots)) for (const child of list) total += countNodes(child);
  return total;
}

export function importProject(raw: string): ImportResult {
  if (raw.length > PROJECT_SIZE_BLOCK) {
    return { ok: false, code: 'E-PROJECT-SIZE', message: '工程文件超过 5MB' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, code: 'E-PARSE', message: 'JSON 解析失败' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, code: 'E-STRUCTURE', message: '工程结构不合法' };
  }

  // 版本交给迁移器：v1 → v2 → … → 当前版本。比当前版本更高的存档明确拒绝，
  // 不做「尽力打开」（丢字段比打不开更难排查）
  let project: Project;
  try {
    project = migrateProject(parsed as Project);
  } catch (error) {
    if (error instanceof SchemaMigrationError) {
      return { ok: false, code: error.code, message: error.message };
    }
    return { ok: false, code: 'E-SCHEMA-VERSION', message: '工程版本迁移失败' };
  }
  project.schemaVersion = CURRENT_SCHEMA_VERSION;

  if (!Array.isArray(project.pages) || project.pages.length < 1 || project.pages.length > 3) {
    return { ok: false, code: 'E-STRUCTURE', message: '页面数量需在 1–3 之间' };
  }
  if (!Array.isArray(project.nav) || typeof project.assets !== 'object' || project.assets === null) {
    return { ok: false, code: 'E-STRUCTURE', message: '导航或素材表缺失' };
  }

  const seenPaths = new Set<string>();
  let nodes = 0;
  for (const page of project.pages) {
    if (!page?.id || !page.root || typeof page.path !== 'string') {
      return { ok: false, code: 'E-STRUCTURE', message: '页面字段缺失' };
    }
    const normalized = normalizePath(page.path);
    if (seenPaths.has(normalized)) {
      return { ok: false, code: 'E-DUP-PATH', message: '页面路径重复' };
    }
    seenPaths.add(normalized);
    if (page.styles !== undefined && !isValidRuleList(page.styles)) {
      return { ok: false, code: 'E-STYLES', message: `页面 ${page.path} 的样式集不合法` };
    }
    nodes += countNodes(page.root);
    if (nodes > NODE_LIMIT) {
      return { ok: false, code: 'E-NODE-LIMIT', message: `节点数超过 ${NODE_LIMIT}` };
    }
  }
  if (project.globalStyles !== undefined && !isValidRuleList(project.globalStyles)) {
    return { ok: false, code: 'E-STYLES', message: '全局样式集不合法' };
  }
  if (
    project.site !== undefined &&
    (!project.site ||
      typeof project.site !== 'object' ||
      (project.site.description !== undefined && typeof project.site.description !== 'string') ||
      (project.site.lang !== undefined && typeof project.site.lang !== 'string'))
  ) {
    return { ok: false, code: 'E-STRUCTURE', message: '站点信息不合法' };
  }

  return { ok: true, project };
}

export function downloadProject(project: Project): Blob {
  return new Blob([serializeProject(project)], { type: 'application/json' });
}

export function projectFileName(project: Project): string {
  const safe = project.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '-');
  return `${safe || 'project'}.wp.json`;
}
