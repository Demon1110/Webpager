/**
 * “粘贴 HTML → 存为片段”（§5.5 净化通道 + §5.7 模板约定）。
 * 约束：净化后必须是单一根元素（否则 F-MULTIROOT）；`{{param.x}}` 自动登记为文本参数。
 */
import type { ParamSpec } from '../model/types';
import { defaultParsePipeline, type ParsePipeline } from '../parse/pipeline';
import type { SanitizeResult } from '../sanitize/sanitizeHtml';
import type { CustomFragmentRecord } from './customStore';
import type { BuiltinFragment } from './registry';

export interface LostInteraction {
  scripts: number;
  buttons: number;
}

export type CreateFragmentResult =
  | { ok: true; fragment: BuiltinFragment; record: CustomFragmentRecord; sanitize: SanitizeResult }
  | { ok: false; code: string; message: string; sanitize?: SanitizeResult };

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function hash8(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 8);
}

function randomId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) out += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `custom-${out}`;
}

/** 统计净化后根元素个数（用于 F-MULTIROOT） */
function rootCount(html: string): number {
  const doc = new DOMParser().parseFromString(`<div id="__wp_wrap">${html}</div>`, 'text/html');
  const wrap = doc.getElementById('__wp_wrap');
  return wrap ? [...wrap.children].length : 0;
}

/** `{{param.key}}` → 文本参数声明 */
function collectParams(html: string): ParamSpec[] {
  const keys = new Set<string>();
  for (const match of html.matchAll(/\{\{\s*param\.([a-zA-Z0-9_]+)\s*\}\}/g)) keys.add(match[1]);
  return [...keys].map((key) => ({
    key,
    label: key,
    type: 'text' as const,
    required: false,
    maxLength: 200,
    default: ''
  }));
}

export function createFragmentFromHtml(input: {
  name: string;
  group?: string;
  html: string;
  /** 解析管线；插件可加 pre/doc/post stage，不传走默认（净化） */
  pipeline?: ParsePipeline;
}): CreateFragmentResult {
  const name = input.name.trim();
  if (!name) return { ok: false, code: 'E-FRAG-NAME', message: '片段名称不能为空' };
  if (name.length > 24) return { ok: false, code: 'E-FRAG-NAME', message: '片段名称不超过 24 字' };
  if (!input.html.trim()) return { ok: false, code: 'E-FRAG-EMPTY', message: '粘贴内容为空' };

  const pipeline = input.pipeline ?? defaultParsePipeline;
  const parsed = pipeline.run(input.html);
  const sanitize: SanitizeResult = { ...parsed.stats, html: parsed.html };
  const roots = rootCount(sanitize.html);
  if (roots === 0) {
    return { ok: false, code: 'F-MULTIROOT', message: '净化后没有可用的根元素', sanitize };
  }
  if (roots > 1) {
    return {
      ok: false,
      code: 'F-MULTIROOT',
      message: `片段必须是单一根元素，当前有 ${roots} 个；请用一个容器包起来`,
      sanitize
    };
  }

  const templateHtml = sanitize.html.trim();
  const id = randomId();
  const scopeClass = `wp-f-${id}-${hash8(templateHtml)}`;
  const record: CustomFragmentRecord = {
    id,
    name,
    group: input.group?.trim() || 'custom',
    templateHtml,
    createdAt: new Date().toISOString(),
    lostInteraction: lostInteractionOf(sanitize)
  };

  return {
    ok: true,
    sanitize,
    record,
    fragment: {
      id,
      name,
      group: record.group,
      scopeClass,
      version: '1.0.0',
      params: collectParams(templateHtml),
      slots: [],
      templateHtml,
      styleCss: '',
      lostInteraction: lostInteractionOf(sanitize)
    }
  };
}

export type CreateTemplateFragmentResult =
  | { ok: true; fragment: BuiltinFragment; record: CustomFragmentRecord }
  | { ok: false; code: string; message: string };

/**
 * 用已经可信的模板 HTML 建片段（“选中节点树另存为片段”走这里）。
 * 与粘贴通道的差别：不跑 sanitize（源是净化过的节点树），但仍校验名称与单一根元素。
 */
export function createFragmentFromTemplate(input: {
  name: string;
  group?: string;
  templateHtml: string;
}): CreateTemplateFragmentResult {
  const name = input.name.trim();
  if (!name) return { ok: false, code: 'E-FRAG-NAME', message: '片段名称不能为空' };
  if (name.length > 24) return { ok: false, code: 'E-FRAG-NAME', message: '片段名称不超过 24 字' };

  const templateHtml = input.templateHtml.trim();
  if (!templateHtml) return { ok: false, code: 'E-FRAG-EMPTY', message: '选中内容为空' };
  const roots = rootCount(templateHtml);
  if (roots !== 1) {
    return {
      ok: false,
      code: 'F-MULTIROOT',
      message: `片段必须是单一根元素，当前有 ${roots} 个；请选中一个容器再另存`
    };
  }

  const id = randomId();
  const record: CustomFragmentRecord = {
    id,
    name,
    group: input.group?.trim() || 'custom',
    templateHtml,
    createdAt: new Date().toISOString()
  };
  return {
    ok: true,
    record,
    fragment: {
      id,
      name,
      group: record.group,
      scopeClass: `wp-f-${id}-${hash8(templateHtml)}`,
      version: '1.0.0',
      params: collectParams(templateHtml),
      slots: [],
      templateHtml,
      styleCss: ''
    }
  };
}

/** 粘贴通道丢掉的交互（§5.11）：脚本被剥离或按钮被转成 span/a 即算 */
export function lostInteractionOf(result: SanitizeResult): LostInteraction | undefined {
  const scripts = result.removedScripts;
  const buttons = result.convertedButtons;
  return scripts > 0 || buttons > 0 ? { scripts, buttons } : undefined;
}

/** 从存储记录还原成可渲染的片段 */
export function fragmentFromRecord(record: CustomFragmentRecord): BuiltinFragment {
  return {
    id: record.id,
    name: record.name,
    group: record.group,
    scopeClass: `wp-f-${record.id}-${hash8(record.templateHtml)}`,
    version: '1.0.0',
    params: collectParams(record.templateHtml),
    slots: [],
    templateHtml: record.templateHtml,
    styleCss: '',
    lostInteraction: record.lostInteraction
  };
}
