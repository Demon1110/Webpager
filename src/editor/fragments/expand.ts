/**
 * 片段展开（"万物皆节点"的核心一步）：
 * 组件/片段插入时不再生成"实例节点"，而是把模板渲染成 HTML 后解析成**普通节点树**，
 * 之后每个元素都能被选中、拖拽、改属性——与手写 DOM 完全同权。
 *
 * 展开规则：
 * - 模板参数取默认值渲染，slot 位置留空（结构容器仍在，可直接往里拖）
 * - 根元素挂 scopeClass，片段自带样式继续生效
 * - class → `classList`，style → `inlineStyle`，其余属性进 `attrs`（危险属性剔除）
 * - 根节点记 `sourceFragmentId`，仅用于导出时收集片段脚本与样式溯源
 */
import { componentTypes, type ComponentTypeRegistry } from '../model/components';
import { createElementNode, createTextNode } from '../model/project';
import type { ElementNode, FragmentManifest, Node, PropValue } from '../model/types';
import { applyScopeClass, renderFragment } from './template';

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr'
]);

const URL_ATTRS = new Set(['href', 'src', 'action', 'poster', 'cite', 'data', 'background', 'formaction']);

function safeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return true;
  if (/^(javascript|vbscript|file):/i.test(trimmed)) return false;
  if (/^data:/i.test(trimmed) && !/^data:image\//i.test(trimmed)) return false;
  return true;
}

function cleanAttrs(el: Element, registry: ComponentTypeRegistry = componentTypes): Record<string, string> {
  const out: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name === 'class' || name === 'style') continue;
    // data-wp-nav 是导航装配占位，必须保留（导航项来自工程 nav，不落到节点树里）
    // 组件类型的识别标记（data-wp-carousel 等）也要保留，否则粘贴/展开后就认不回来
    if (name === 'data-wp-nav' || registry.isMarkerAttr(name)) {
      out[name] = attr.value;
      continue;
    }
    if (name.startsWith('on') || name.startsWith('data-wp') || name === 'srcdoc') continue;
    if (URL_ATTRS.has(name) && !safeUrl(attr.value)) continue;
    out[name] = attr.value;
  }
  return out;
}

/** 内联样式文本 → 属性表；危险值单条丢弃 */
export function parseInlineStyleText(text: string | null): Record<string, string> | undefined {
  if (!text) return undefined;
  const out: Record<string, string> = {};
  for (const chunk of text.split(';')) {
    const index = chunk.indexOf(':');
    if (index === -1) continue;
    const prop = chunk.slice(0, index).trim().toLowerCase();
    const value = chunk.slice(index + 1).trim();
    if (!prop || !value) continue;
    if (/javascript:|expression\s*\(|-moz-binding|<|>/i.test(value)) continue;
    out[prop] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function classListOf(el: Element): string[] {
  return (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
}

function toNode(node: globalThis.Node, registry: ComponentTypeRegistry = componentTypes): Node[] {
  if (node.nodeType === 3) {
    const raw = node.textContent ?? '';
    // 模板缩进产生纯空白文本：只在含换行时丢弃（避免把 `<span>a</span> <span>b</span>` 的间隙吃掉）
    if (raw.includes('\n')) {
      const collapsed = raw.replace(/\s+/g, ' ').trim();
      return collapsed ? [createTextNode(collapsed)] : [];
    }
    if (raw.trim() === '') return [createTextNode(raw)];
    return [createTextNode(raw.replace(/\s+/g, ' '))];
  }
  if (node.nodeType !== 1) return [];
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const children = VOID_TAGS.has(tag) ? [] : Array.from(el.childNodes).flatMap((child) => toNode(child, registry));
  return [
    createElementNode(tag, {
      attrs: cleanAttrs(el, registry),
      classList: classListOf(el),
      inlineStyle: parseInlineStyleText(el.getAttribute('style')),
      children
    })
  ];
}

/** HTML 字符串 → 节点数组（多根时原样返回，由调用方决定容器） */
export function htmlToNodes(html: string, registry: ComponentTypeRegistry = componentTypes): Node[] {
  const doc = new DOMParser().parseFromString(`<div id="__wp_expand">${html}</div>`, 'text/html');
  const root = doc.getElementById('__wp_expand');
  if (!root) return [];
  return Array.from(root.childNodes).flatMap((node) => toNode(node, registry));
}

export interface ExpandInput {
  id: string;
  templateHtml: string;
  scopeClass?: string;
  params?: FragmentManifest['params'];
}

/** 渲染 + 解析：返回可插入的单根节点（模板多根时包一层 div） */
export function expandFragment(
  input: ExpandInput,
  props: Record<string, PropValue> = {},
  slotsHtml: Record<string, string> = {},
  registry: ComponentTypeRegistry = componentTypes
): ElementNode | null {
  const manifest: FragmentManifest = {
    id: input.id,
    name: input.id,
    group: 'custom',
    scopeClass: input.scopeClass ?? '',
    version: '1.0.0',
    params: input.params ?? [],
    slots: []
  };
  let html = renderFragment({ manifest, template: input.templateHtml, props, slots: slotsHtml });
  if (input.scopeClass) html = applyScopeClass(html, input.scopeClass);

  let nodes = htmlToNodes(html, registry);
  if (nodes.length === 0) return null;
  if (nodes.length === 1 && nodes[0].kind === 'text') {
    nodes = [createElementNode('p', { children: nodes })];
  }
  let root: ElementNode;
  if (nodes.length === 1 && nodes[0].kind === 'element') root = nodes[0];
  else root = createElementNode('div', { children: nodes });

  root.sourceFragmentId = input.id;
  // 展开即打标：模板里的 data-wp-* 标记对应已注册组件类型时，挂上 componentType
  registry.recognize(root);
  return root;
}
