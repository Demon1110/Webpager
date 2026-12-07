/**
 * 片段模板引擎（§5.7 / §5.10）：
 * - `{{param.<key>}}` 文本参数（转义插入）；富文本参数原样插入（已在 paste 时净化）
 * - `<slot name="x"></slot>` 插槽，由调用方给出已渲染的子节点 HTML
 * - 根元素自动挂 scopeClass 与片段 id 标记
 */
import type { FragmentManifest, PropValue } from '../model/types';

export function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface RenderFragmentInput {
  manifest: FragmentManifest;
  template: string;
  props?: Record<string, PropValue>;
  /** slotName → 已渲染的 HTML */
  slots?: Record<string, string>;
}

export function renderFragment({ manifest, template, props = {}, slots = {} }: RenderFragmentInput): string {
  let html = template;

  html = html.replace(/\{\{\s*param\.([a-zA-Z0-9_]+)\s*\}\}/g, (_all, key: string) => {
    const spec = manifest.params.find((param) => param.key === key);
    const raw = props[key] ?? spec?.default ?? '';
    if (typeof raw === 'object' && raw !== null && 'html' in raw) return raw.html;
    if (typeof raw === 'object' && raw !== null && 'assetId' in raw) return `<span data-asset="${escapeText(raw.assetId)}"></span>`;
    return escapeText(String(raw));
  });

  html = html.replace(/<slot\s+name="([a-zA-Z0-9_-]+)"\s*><\/slot>/g, (_all, name: string) => slots[name] ?? '');

  // 兜底：未声明的 slot 也替换为空，避免把标签带进产物
  html = html.replace(/<slot\s+name="[a-zA-Z0-9_-]+"\s*\/>/g, '');

  return html;
}

/** 给根元素补 scopeClass（构建期生成的常量），保证片段样式作用域 */
export function applyScopeClass(html: string, scopeClass: string): string {
  const match = /^(\s*)<([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/.exec(html);
  if (!match) return html;
  const [, lead, tag, rest] = match;
  if (new RegExp(`class="[^"]*\\b${scopeClass}\\b`).test(rest)) return html;
  const withClass = /\bclass="/.test(rest)
    ? rest.replace(/class="/, `class="${scopeClass} `)
    : `${rest} class="${scopeClass}"`;
  return html.replace(match[0], `${lead}<${tag}${withClass}>`);
}
