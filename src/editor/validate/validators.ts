/**
 * 校验器（§6.1）：对象是最终 HTML（renderDocument 之后交给 DOMParser）。
 */
import type { Project } from '../model/types';

export type Severity = 'Blocker' | 'Warning' | 'Info';

export interface ValidationRecord {
  code: string;
  severity: Severity;
  message: string;
  detail?: Record<string, string | number | string[]>;
}

export const CSS_BYTES_WARN = 60 * 1024;
export const CSS_BYTES_BLOCK = 80 * 1024;
export const PROJECT_SIZE_BLOCK = 5 * 1024 * 1024;
export const NODE_LIMIT = 1000;

export function normalizePath(path: string): string {
  const trimmed = path.trim();
  if (trimmed === '' || trimmed === '/') return '/';
  const withoutDot = trimmed.replace(/^\.\//, '/');
  const withSlash = withoutDot.startsWith('/') ? withoutDot : `/${withoutDot}`;
  return withSlash.replace(/\/index\.html$/, '/');
}

function countNodes(project: Project): number {
  let total = 0;
  const visit = (node: { kind: string; children?: unknown[] | null; slots?: Record<string, unknown[]> }) => {
    total += 1;
    if (Array.isArray(node.children)) for (const child of node.children) visit(child as never);
    if (node.slots) for (const list of Object.values(node.slots)) for (const child of list) visit(child as never);
  };
  for (const page of project.pages) visit(page.root);
  return total;
}

export interface ValidationInput {
  project: Project;
  /** 每个 pageId 对应的最终 HTML */
  htmlByPage: Map<string, string>;
  cssBytes: number;
  knownFragmentIds: Set<string>;
}

export function validate(input: ValidationInput): ValidationRecord[] {
  const records: ValidationRecord[] = [];
  const { project, htmlByPage, cssBytes, knownFragmentIds } = input;

  // E-ALT：未确认的图片
  for (const asset of Object.values(project.assets)) {
    if (asset.altStatus === 'pending') {
      records.push({ code: 'E-ALT', severity: 'Blocker', message: '图片 alt 未确认', detail: { asset: asset.id } });
    }
  }

  // E-DUP-PATH：路径归一化后重复
  const seen = new Map<string, string>();
  for (const page of project.pages) {
    const normalized = normalizePath(page.path);
    const prev = seen.get(normalized);
    if (prev) {
      records.push({
        code: 'E-DUP-PATH',
        severity: 'Blocker',
        message: '两个页面路径归一化后相同',
        detail: { pages: [prev, page.id], path: normalized }
      });
    } else {
      seen.set(normalized, page.id);
    }
  }

  // E-DUPID / E-NAV-LINK / W-EXT-SRC：逐个页面解析最终 HTML
  const paths = new Set(project.pages.map((page) => normalizePath(page.path)));
  for (const [pageId, html] of htmlByPage) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ids = new Map<string, number>();
    for (const el of doc.querySelectorAll('[id]')) {
      const value = el.getAttribute('id')!;
      ids.set(value, (ids.get(value) ?? 0) + 1);
    }
    const duplicated = [...ids.entries()].filter(([, count]) => count > 1).map(([id]) => id);
    if (duplicated.length > 0) {
      records.push({
        code: 'E-DUPID',
        severity: 'Blocker',
        message: '最终 HTML 存在重复 id',
        detail: { page: pageId, ids: duplicated }
      });
    }

    for (const anchor of doc.querySelectorAll('a[href]')) {
      const href = anchor.getAttribute('href')!.trim();
      if (/^(https?:|mailto:|tel:)/i.test(href)) continue;
      const [rawPath] = href.split('#');
      if (rawPath === '' || href.startsWith('#')) continue;
      const normalized = normalizePath(rawPath);
      if (!paths.has(normalized)) {
        records.push({
          code: 'E-NAV-LINK',
          severity: 'Blocker',
          message: '站内链接未命中任何页 path',
          detail: { page: pageId, href }
        });
      }
    }

    for (const img of doc.querySelectorAll('img')) {
      const src = img.getAttribute('src') ?? '';
      if (/^https?:/i.test(src)) {
        records.push({ code: 'W-EXT-SRC', severity: 'Warning', message: '外链图片未本地化', detail: { page: pageId, src } });
      }
    }
  }

  // E-NAV-LINK：导航项
  const visitNav = (items: Project['nav']) => {
    for (const item of items) {
      if (item.label.trim() === '') {
        records.push({ code: 'W-NAV-LABEL', severity: 'Warning', message: '导航项 label 为空', detail: { nav: item.id } });
      }
      const href = item.href.trim();
      if (!/^(https?:|mailto:|tel:)/i.test(href) && !paths.has(normalizePath(href.split('#')[0] || '/'))) {
        records.push({ code: 'E-NAV-LINK', severity: 'Blocker', message: '导航项链接未命中任何页 path', detail: { nav: item.id, href } });
      }
      visitNav(item.children);
    }
  };
  visitNav(project.nav);

  // E-FRAG-MISSING
  const visitNode = (node: { kind: string; fragment?: { id: string } | null; children?: unknown[] | null; slots?: Record<string, unknown[]> }) => {
    if (node.fragment && !knownFragmentIds.has(node.fragment.id)) {
      records.push({ code: 'E-FRAG-MISSING', severity: 'Blocker', message: '片段 id 不在注册表中', detail: { fragment: node.fragment.id } });
    }
    if (Array.isArray(node.children)) for (const child of node.children) visitNode(child as never);
    if (node.slots) for (const list of Object.values(node.slots)) for (const child of list) visitNode(child as never);
  };
  for (const page of project.pages) visitNode(page.root);

  // 容量
  if (countNodes(project) > NODE_LIMIT) {
    records.push({ code: 'E-NODE-LIMIT', severity: 'Blocker', message: '节点数超过上限', detail: { limit: NODE_LIMIT } });
  }
  const projectBytes = JSON.stringify(project).length;
  if (projectBytes > PROJECT_SIZE_BLOCK) {
    records.push({ code: 'E-PROJECT-SIZE', severity: 'Blocker', message: '工程 JSON 超过 5MB', detail: { bytes: projectBytes } });
  }

  // CSS 体积两档
  if (cssBytes > CSS_BYTES_BLOCK) {
    records.push({ code: 'E-CSS-BYTES', severity: 'Blocker', message: '导出 CSS 超过 80KB', detail: { bytes: cssBytes } });
  } else if (cssBytes > CSS_BYTES_WARN) {
    records.push({ code: 'W-CSS-BYTES', severity: 'Warning', message: '导出 CSS 落在 60–80KB', detail: { bytes: cssBytes } });
  }

  return records;
}

export function hasBlocker(records: ValidationRecord[]): boolean {
  return records.some((record) => record.severity === 'Blocker');
}
