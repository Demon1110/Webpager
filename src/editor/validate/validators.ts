/**
 * 校验器（§6.1）：对象是最终 HTML（renderDocument 之后交给 DOMParser）。
 */
import { getFragment } from '../fragments/registry';
import { walkElements } from '../model/treeIterator';
import type { Node, Project } from '../model/types';
import { isPaletteColor } from '../tailwind/palette';
import { parseUtilityClass } from '../tailwind/parseUtilityClass';
import { ruleForClass } from '../tailwind/runtime';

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
export const ASSET_TOTAL_WARN = 200 * 1024 * 1024;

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

/** 树里是否有非空类名（快照为空时用于判 E-SNAPSHOT） */
function hasClassName(node: Node): boolean {
  if (node.kind === 'text') return false;
  if (node.classList.some((name) => name.trim() !== '')) return true;
  if ((node.children ?? []).some((child) => hasClassName(child))) return true;
  for (const list of Object.values(node.slots ?? {})) if (list.some((child) => hasClassName(child))) return true;
  return false;
}

export interface ValidationInput {
  project: Project;
  /** 每个 pageId 对应的最终 HTML */
  htmlByPage: Map<string, string>;
  cssBytes: number;
  knownFragmentIds: Set<string>;
  /** 运行时快照；显式传空串且树里有类名时记 E-SNAPSHOT */
  utilitiesCss?: string;
  /** 几何指纹偏差项（>4px） */
  geometryDrift?: { nodeId: string; viewport: number; deltaPx: number }[];
  /** 渲染期抛错 */
  renderErrors?: { page: string; path: string; message: string }[];
  /** 素材实际字节（用于 W-ASSET-TOTAL） */
  assetBytes?: Record<string, number>;
}

export function validate(input: ValidationInput): ValidationRecord[] {
  const records: ValidationRecord[] = [];
  const { project, htmlByPage, cssBytes, knownFragmentIds } = input;
  const pagePathOf = new Map(project.pages.map((page) => [page.id, normalizePath(page.path)]));

  // E-ALT：未确认的图片
  // 只算「真的被页面用到的」素材：素材库里躺着没插进任何页面的图不该拦导出
  // （以前是遍历全部 assets，导致传了几张备用图就再也导不出来）。
  const usedAssetIds = new Set<string>();
  for (const page of project.pages) {
    for (const node of walkElements(page.root)) {
      if (node.tag === 'img' && node.assetId) usedAssetIds.add(node.assetId);
    }
  }
  for (const asset of Object.values(project.assets)) {
    if (asset.altStatus === 'pending' && usedAssetIds.has(asset.id)) {
      records.push({
        code: 'E-ALT',
        severity: 'Blocker',
        message: `图片「${asset.fileName}」的 alt 待确认：选中它，在右侧检视器补一句描述，或点「装饰性」`,
        detail: { asset: asset.id }
      });
    }
  }

  // W-SCRIPT：粘贴时剥离过脚本或去掉了按钮交互（Info，次数）
  const sanitize = project.sanitize;
  if (sanitize && (sanitize.scripts > 0 || sanitize.buttons > 0)) {
    records.push({
      code: 'W-SCRIPT',
      severity: 'Info',
      message: '粘贴时剥离过脚本或去掉了按钮交互',
      detail: { scripts: sanitize.scripts, buttons: sanitize.buttons }
    });
  }

  // 粘贴期告警：W-INLINE-DROP / W-BTN-HREF-DROP / W-ALT-CONFLICT
  for (const warning of project.pasteWarnings ?? []) {
    const message =
      warning.code === 'W-INLINE-DROP'
        ? '粘贴 inlineStyle 中的颜色声明未通过校验，已丢弃'
        : warning.code === 'W-BTN-HREF-DROP'
          ? 'button 的 data-href 未通过 scheme 白名单，按无链接处理'
          : '粘贴元素自带 alt 与已有资产不一致';
    records.push({
      code: warning.code,
      severity: 'Warning',
      message,
      detail: { detail: warning.detail, ...(warning.assetId ? { asset: warning.assetId } : {}) }
    });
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

  // 各页锚点集合（供组合型链接校验）
  const anchorsByPath = new Map<string, Set<string>>();
  for (const [pageId, html] of htmlByPage) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const anchors = new Set<string>();
    for (const el of doc.querySelectorAll('[id]')) anchors.add(el.getAttribute('id')!.trim());
    anchorsByPath.set(pagePathOf.get(pageId) ?? '/', anchors);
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
      const [rawPath, rawAnchor] = href.split('#');
      if (rawPath === '' && rawAnchor === undefined) continue;
      const targetPath = rawPath === '' ? pagePathOf.get(pageId) ?? '/' : normalizePath(rawPath);
      if (!paths.has(targetPath)) {
        records.push({
          code: 'E-NAV-LINK',
          severity: 'Blocker',
          message: '站内链接未命中任何页 path',
          detail: { page: pageId, href }
        });
        continue;
      }
      if (rawAnchor) {
        const anchors = anchorsByPath.get(targetPath);
        if (!anchors || !anchors.has(rawAnchor)) {
          records.push({
            code: 'E-NAV-LINK',
            severity: 'Blocker',
            message: '锚点未命中目标页的 id',
            detail: { page: pageId, href }
          });
        }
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
      const [navPath, navAnchor] = href.split('#');
      const isExternal = /^(https?:|mailto:|tel:)/i.test(href);
      if (!isExternal) {
        const target = navPath === '' ? '/' : normalizePath(navPath);
        if (!paths.has(target)) {
          records.push({ code: 'E-NAV-LINK', severity: 'Blocker', message: '导航项链接未命中任何页 path', detail: { nav: item.id, href } });
        } else if (navAnchor && !anchorsByPath.get(target)?.has(navAnchor)) {
          records.push({ code: 'E-NAV-LINK', severity: 'Blocker', message: '导航项锚点未命中目标页 id', detail: { nav: item.id, href } });
        }
      }
      visitNav(item.children);
    }
  };
  visitNav(project.nav);

  // E-FRAG-MISSING / E-FRAG-PARAM / W-FRAG-PARAM / W-SLOT-EMPTY / E-PARSE / W-TW-UNDEFINED
  const seenUndefinedColor = new Set<string>();
  const visitNode = (node: Node, path: string) => {
    if (node.kind === 'text') return;
    const label = path ? `${path}/${node.id}` : node.id;

    if (node.parseStatus === 'parseError') {
      records.push({ code: 'E-PARSE', severity: 'Blocker', message: '节点处于 parseError 状态', detail: { node: node.id } });
    }

    if (node.fragment) {
      const fragment = getFragment(node.fragment.id);
      if (!fragment || !knownFragmentIds.has(node.fragment.id)) {
        records.push({ code: 'E-FRAG-MISSING', severity: 'Blocker', message: '片段 id 不在注册表中', detail: { fragment: node.fragment.id } });
      } else {
        for (const spec of fragment.params) {
          const value = node.props?.[spec.key];
          const empty = value === undefined || value === '' || value === null;
          if (spec.required && empty) {
            records.push({
              code: 'E-FRAG-PARAM',
              severity: 'Blocker',
              message: '必填片段参数缺值',
              detail: { node: node.id, param: spec.key }
            });
            continue;
          }
          if (spec.type === 'image') {
            const assetId = value && typeof value === 'object' && 'assetId' in value ? value.assetId : null;
            const missing = !assetId || !project.assets[assetId];
            if (missing) {
              records.push({
                code: 'E-FRAG-PARAM',
                severity: 'Blocker',
                message: '图片参数指向不存在的素材',
                detail: { node: node.id, param: spec.key }
              });
            }
          }
          if (spec.type === 'text' && spec.maxLength && typeof value === 'string' && value.length > spec.maxLength) {
            records.push({
              code: 'W-FRAG-PARAM',
              severity: 'Warning',
              message: '文本参数超过 maxLength',
              detail: { node: node.id, param: spec.key, length: value.length, max: spec.maxLength }
            });
          }
        }

        for (const spec of fragment.slots) {
          if (spec.required && (node.slots?.[spec.name] ?? []).length === 0) {
            records.push({
              code: 'W-SLOT-EMPTY',
              severity: 'Warning',
              message: '必填插槽为空',
              detail: { node: node.id, slot: spec.name }
            });
          }
        }
      }
    }

    for (const raw of node.classList) {
      // `wp-page` / `wp-n-*` / `wp-f-*` 是编辑器自己的命名空间，不是工具类，不该报
      if (raw.startsWith('wp-')) continue;
      const token = parseUtilityClass(raw);
      if (!token) continue;
      // 判据是「能不能真的生成规则」，不是「值长得像不像调色板颜色」：
      // `text-3xl` / `border-0` / `sm:text-4xl` 同样是 text-/border- 开头，
      // 以前一律按颜色去比色板，于是每个字号类都被误报成「颜色不在调色板内」。
      if (ruleForClass(raw) !== null) continue;
      if (seenUndefinedColor.has(raw)) continue;
      seenUndefinedColor.add(raw);
      const isColor = token.isColorGroup && ['text', 'bg', 'border', 'ring', 'divide', 'from', 'to', 'via'].includes(token.utility);
      records.push({
        code: 'W-TW-UNDEFINED',
        severity: 'Warning',
        message: isColor && !isPaletteColor(token.value) ? '颜色类不在默认调色板内，运行时不会生成' : '类名没有生成规则（拼写错误或运行时未支持）',
        detail: { node: node.id, className: raw }
      });
    }

    for (const child of node.children ?? []) visitNode(child, label);
    for (const list of Object.values(node.slots ?? {})) for (const child of list) visitNode(child, `${label}#slot`);
  };
  for (const page of project.pages) visitNode(page.root, page.id);

  // E-RENDER：渲染期抛错
  for (const error of input.renderErrors ?? []) {
    records.push({
      code: 'E-RENDER',
      severity: 'Blocker',
      message: '渲染节点时抛错',
      detail: { page: error.page, path: error.path, error: error.message }
    });
  }

  // E-SNAPSHOT：运行时可用但快照为空
  if (input.utilitiesCss !== undefined && input.utilitiesCss.trim() === '') {
    const hasClasses = project.pages.some((page) => hasClassName(page.root));
    if (hasClasses) {
      records.push({ code: 'E-SNAPSHOT', severity: 'Blocker', message: '工具类快照为空，CSS 会缺失', detail: {} });
    }
  }

  // E-GEOMETRY：几何指纹有 >4px 偏差
  const drift = input.geometryDrift ?? [];
  if (drift.length > 0) {
    const worst = drift.reduce((max, item) => (item.deltaPx > max.deltaPx ? item : max), drift[0]);
    records.push({
      code: 'E-GEOMETRY',
      severity: 'Blocker',
      message:
        `画布与导出有 ${drift.length} 处几何偏差超过 4px` +
        `（最大 ${worst.deltaPx.toFixed(1)}px：${worst.nodeId}@${worst.viewport}）`,
      detail: {
        count: drift.length,
        worst: drift.slice(0, 10).map((item) => `${item.nodeId}@${item.viewport}:${item.deltaPx.toFixed(1)}px`)
      }
    });
  }

  // W-ASSET-TOTAL：素材总量超 200MB
  const assetTotal = Object.values(input.assetBytes ?? {}).reduce((sum, bytes) => sum + bytes, 0);
  if (assetTotal > ASSET_TOTAL_WARN) {
    records.push({
      code: 'W-ASSET-TOTAL',
      severity: 'Warning',
      message: '素材总量超过 200MB',
      detail: { bytes: assetTotal }
    });
  }

  // W-IMG-NOSIZE：图片尺寸为 0
  for (const asset of Object.values(project.assets)) {
    if (asset.mime !== 'image/svg+xml' && (asset.width === 0 || asset.height === 0)) {
      records.push({ code: 'W-IMG-NOSIZE', severity: 'Warning', message: '图片宽高为 0，导出不写尺寸属性', detail: { asset: asset.id } });
    }
  }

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
