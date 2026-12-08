/**
 * 导出（§5.9 / §6.2）：内存文件表 → zip。
 * 只有一种产物形态：独立静态站点。
 */
import { genericRulesCss, nodeRuleDeclMap, rulesToCss } from '../model/styleSheet';
import { THEME_TOGGLE_CLASS, themeNeedsRuntime, themeRuntimeScript } from '../model/themeSwitch';
import type { AssetMeta, Breakpoint, Node, Project, SanitizeStats } from '../model/types';
import { withMotionScript } from '../motion/motion';
import { buildOverrideCss, renderDocument, type RenderContext } from '../render/renderNode';
import { hasBlocker, validate, type ValidationRecord } from '../validate/validators';
import { CodeGeneratorRegistry } from './generators';
import { buildZip, type ZipEntry } from './zip';

export interface Report {
  projectUpdatedAt: string;
  generatedAt: string;
  runtimeMode: 'normal' | 'restricted';
  validations: ValidationRecord[];
  assets: { id: string; fileName: string; bytes: number; origin: AssetMeta['origin'] }[];
  cssBytes: number;
  jsBytes: number;
  strippedScripts: number;
  strippedTags: number;
  strippedAttrs: number;
  strippedStyles: number;
  strippedComments: number;
  convertedButtons: number;
  skippedLazy: number;
  previewSkipped: boolean;
}

export interface ExportOptions {
  runtimeMode?: 'normal' | 'restricted';
  /** 内部/测试用；正常导出恒产出 report.json */
  includeReport?: false;
  utilitiesCss?: string;
  baseCss?: string;
  fragmentsCss?: string;
  motionJs?: string;
  fragmentScripts?: Record<string, string>;
  blobOfAsset?: (asset: AssetMeta) => Uint8Array | null;
  /** 指纹偏差（>4px）项，传入则参与 E-GEOMETRY 判定 */
  geometryDrift?: { nodeId: string; viewport: number; deltaPx: number }[];
  /** 插件代码生成器：产物追加进 zip，CSS/JS 体积一并统计 */
  generators?: CodeGeneratorRegistry;
}

export interface ExportResult {
  name: string;
  files: ZipEntry[];
  report: Report;
  blocked: boolean;
}

const encoder = new TextEncoder();
const bytesOf = (text: string): Uint8Array => encoder.encode(text);

/** 页面上有没有明暗切换按钮（展开后的普通节点，看 classList 即可） */
function hasThemeToggle(project: Project): boolean {
  const walk = (node: Node): boolean => {
    if (node.kind !== 'element') return false;
    if (node.classList.includes(THEME_TOGGLE_CLASS)) return true;
    if (node.children?.some(walk)) return true;
    return Object.values(node.slots ?? {}).some((list) => list.some(walk));
  };
  return project.pages.some((page) => walk(page.root));
}

/** 页面自定义样式集里有"通用选择器规则"才产独立 css 文件；只有节点规则时折进 site.css */
function pageCssPathOf(_project: Project, page: Project['pages'][number]): string | null {
  return genericRulesCss(page.styles) ? `css/pages/${page.id}.css` : null;
}

export function exportProject(
  project: Project,
  knownFragmentIds: Set<string>,
  options: ExportOptions = {}
): ExportResult {
  const runtimeMode = options.runtimeMode ?? 'normal';
  const overrides = new Map<string, string[]>();
  const hiddens = new Map<string, Breakpoint[]>();
  const files: ZipEntry[] = [];
  const htmlByPage = new Map<string, string>();
  const renderErrors: { page: string; path: string; message: string }[] = [];

  const toggle = hasThemeToggle(project);
  const themeRuntime = project.theme && themeNeedsRuntime(project.theme.scheme, toggle) ? themeRuntimeScript() : '';

  for (const page of project.pages) {
    try {
      const ctx: RenderContext = {
        mode: 'export',
        nav: project.nav,
        assets: project.assets,
        overrides,
        hiddens,
        theme: project.theme,
        site: project.site,
        scripts: themeRuntime ? ['js/theme.js'] : [],
        // 页面自定义样式集：节点规则折进覆盖类，通用选择器规则单独成文件
        ruleDecls: nodeRuleDeclMap(page.styles, project.globalStyles),
        extraCss: pageCssPathOf(project, page) ? [pageCssPathOf(project, page)!] : []
      };
      const html = renderDocument(page, ctx);
      htmlByPage.set(page.id, html);
      const path = page.path === '/' ? 'index.html' : page.path.replace(/^\//, '').replace(/\.html$/, '') + '.html';
      files.push({ path, data: bytesOf(options.motionJs ? withMotionScript(html) : html) });
    } catch (error) {
      renderErrors.push({ page: page.id, path: page.path, message: error instanceof Error ? error.message : String(error) });
    }
  }

  const siteCss = [buildOverrideCss(overrides, hiddens), rulesToCss(project.globalStyles)].filter(Boolean).join('\n');
  // 每页通用选择器规则 → 独立文件（主题 / 工具类不动，只多一页规则）
  for (const page of project.pages) {
    const css = genericRulesCss(page.styles);
    const path = pageCssPathOf(project, page);
    if (css && path) files.push({ path, data: bytesOf(css) });
  }
  const utilitiesCss = runtimeMode === 'normal' ? (options.utilitiesCss ?? '') : '';
  const cssFiles: ZipEntry[] = [
    { path: 'css/base.css', data: bytesOf(options.baseCss ?? '') },
    { path: 'css/fragments.css', data: bytesOf(options.fragmentsCss ?? '') }
  ];
  if (utilitiesCss) cssFiles.push({ path: 'css/utilities.css', data: bytesOf(utilitiesCss) });
  cssFiles.push({ path: 'css/site.css', data: bytesOf(siteCss) });

  files.push(...cssFiles);

  const motionJs = options.motionJs ?? '';
  const fragmentScripts = options.fragmentScripts ?? {};
  const jsFiles: ZipEntry[] = [];
  if (motionJs) jsFiles.push({ path: 'js/motion.js', data: bytesOf(motionJs) });
  if (themeRuntime) jsFiles.push({ path: 'js/theme.js', data: bytesOf(themeRuntime) });
  for (const [fragmentId, code] of Object.entries(fragmentScripts)) {
    jsFiles.push({ path: `js/${fragmentId}.js`, data: bytesOf(code) });
  }
  files.push(...jsFiles);

  let assetBytes = 0;
  const assetByteMap: Record<string, number> = {};
  const assetReport: Report['assets'] = [];
  for (const asset of Object.values(project.assets)) {
    const data = options.blobOfAsset?.(asset) ?? null;
    if (data) {
      files.push({ path: `assets/${asset.fileName}`, data });
      assetBytes += data.length;
      assetByteMap[asset.id] = data.length;
    }
    assetReport.push({ id: asset.id, fileName: asset.fileName, bytes: asset.bytes, origin: asset.origin });
  }

  // 插件生成器追加产物；体积口径统一按扩展名统计，红线自然覆盖插件产物
  const extraFiles = options.generators?.run({
    project,
    htmlByPage,
    options: options as unknown as Readonly<Record<string, unknown>>
  });
  if (extraFiles?.length) {
    for (const file of extraFiles) {
      files.push({
        path: file.path,
        data: typeof file.content === 'string' ? bytesOf(file.content) : file.content
      });
    }
  }
  const cssBytes = files.filter((file) => file.path.endsWith('.css')).reduce((sum, file) => sum + file.data.length, 0);
  const jsBytes = files.filter((file) => file.path.endsWith('.js')).reduce((sum, file) => sum + file.data.length, 0);

  const validations = validate({
    project,
    htmlByPage,
    cssBytes,
    knownFragmentIds,
    utilitiesCss: options.utilitiesCss,
    geometryDrift: options.geometryDrift,
    renderErrors,
    assetBytes: assetByteMap
  });
  const blocked = hasBlocker(validations);

  const sanitize: Partial<SanitizeStats> = project.sanitize ?? {};
  const report: Report = {
    projectUpdatedAt: project.updatedAt,
    generatedAt: new Date().toISOString(),
    runtimeMode,
    validations,
    assets: assetReport,
    cssBytes,
    jsBytes,
    strippedScripts: sanitize.scripts ?? 0,
    strippedTags: sanitize.tags ?? 0,
    strippedAttrs: sanitize.attrs ?? 0,
    strippedStyles: sanitize.styles ?? 0,
    strippedComments: sanitize.comments ?? 0,
    convertedButtons: sanitize.buttons ?? 0,
    skippedLazy: sanitize.lazy ?? 0,
    previewSkipped: true
  };

  if (options.includeReport !== false) {
    files.push({ path: 'report.json', data: bytesOf(JSON.stringify(report, null, 2)) });
  }

  void assetBytes;
  return { name: 'site.zip', files, report, blocked };
}

export function zipExport(exported: ExportResult): Uint8Array {
  return buildZip(exported.files);
}
