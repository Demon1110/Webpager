/**
 * 粘贴解析管线（对应 GrapesJS `parser/config.ts` 的 preParser / parserHtml / parserCss / textTags 思路）。
 *
 * 一条 HTML 从剪贴板进来要过三步，每步都可插：
 * 1. `pre`：纯字符串改写（去 BOM、把 Word/公众号的怪标签抹平、补自闭合）；
 * 2. `doc`：拿到 DOM 之后按元素改（白名单净化、把 `<div class="heading">` 认成 h2…）；
 * 3. `post`：字符串收尾（压缩空节点、给根节点补 `data-wp-paste`）。
 *
 * 净化本身也退化成第 2 步的一个默认 stage，插件可以关掉或替换它 —— 这点和 GrapesJS 一致：
 * 平台给安全底线，业务自己再加规则。
 */
import {
    DEFAULT_ALLOWED_TAGS,
    emptySanitizeResult,
    sanitizeElementInPlace,
    type SanitizeResult
} from '../sanitize/sanitizeHtml';

export interface ParseContext {
  /** 进入管线时的原始 HTML */
  readonly raw: string;
  /** 当前根元素（`doc` 阶段可增删子节点） */
  readonly root: Element;
  /** 净化统计，后续 stage 可以继续累加 */
  readonly stats: SanitizeResult;
  /** 面向用户的提示（不太严重的问题，例如"图片 alt 未确认"） */
  readonly warnings: string[];
  /** 各 stage 自由读写的小黑板 */
  readonly meta: Record<string, unknown>;
}

export type PreParser = (html: string, ctx: ParseContext) => string;
export type ElementParser = (root: Element, ctx: ParseContext) => void;

interface Stage<T> {
  id: string;
  fn: T;
  /** 数字小的先跑，同序按注册顺序 */
  priority: number;
}

export interface ParseResult {
  html: string;
  stats: SanitizeResult;
  warnings: string[];
  meta: Record<string, unknown>;
}

export class ParsePipeline {
  private pre: Stage<PreParser>[] = [];
  private doc: Stage<ElementParser>[] = [];
  private post: Stage<(html: string, ctx: ParseContext) => string>[] = [];

  addPre(id: string, fn: PreParser, options: { priority?: number } = {}): () => void {
    return this.add(this.pre, id, fn, options);
  }

  addDoc(id: string, fn: ElementParser, options: { priority?: number } = {}): () => void {
    return this.add(this.doc, id, fn, options);
  }

  addPost(id: string, fn: (html: string, ctx: ParseContext) => string, options: { priority?: number } = {}): () => void {
    return this.add(this.post, id, fn, options);
  }

  remove(id: string): void {
    this.pre = this.pre.filter((stage) => stage.id !== id);
    this.doc = this.doc.filter((stage) => stage.id !== id);
    this.post = this.post.filter((stage) => stage.id !== id);
  }

  list(): { pre: string[]; doc: string[]; post: string[] } {
    return {
      pre: this.pre.map((stage) => stage.id),
      doc: this.doc.map((stage) => stage.id),
      post: this.post.map((stage) => stage.id)
    };
  }

  run(html: string, options: { skip?: string[] } = {}): ParseResult {
    const skip = new Set(options.skip ?? []);
    const doc = new DOMParser().parseFromString('<div id="__wp_parse">' + html + '</div>', 'text/html');
    let root = doc.getElementById('__wp_parse')!;
    const stats = emptySanitizeResult();
    const warnings: string[] = [];
    const meta: Record<string, unknown> = {};
    let working = html;
    const ctx = (): ParseContext => ({ raw: html, root, stats, warnings, meta });

    for (const stage of this.pre) {
      if (skip.has(stage.id)) continue;
      working = stage.fn(working, ctx());
    }

    // 前处理后字符串可能变了，重建一次 DOM 再交给 doc 阶段
    if (working !== html) {
      const fresh = new DOMParser().parseFromString('<div id="__wp_parse">' + working + '</div>', 'text/html');
      root = fresh.getElementById('__wp_parse')!;
    }

    for (const stage of this.doc) {
      if (skip.has(stage.id)) continue;
      stage.fn(root, ctx());
    }

    let out = root.innerHTML;
    for (const stage of this.post) {
      if (skip.has(stage.id)) continue;
      out = stage.fn(out, ctx());
    }
    stats.html = out;
    return { html: out, stats, warnings, meta };
  }

  private add<T>(bucket: Stage<T>[], id: string, fn: T, options: { priority?: number }): () => void {
    const existing = bucket.findIndex((stage) => stage.id === id);
    if (existing >= 0) bucket.splice(existing, 1);
    bucket.push({ id, fn, priority: options.priority ?? 0 });
    bucket.sort((left, right) => left.priority - right.priority);
    return () => this.remove(id);
  }
}

/** 默认的净化 stage：白名单 + 属性清洗 + 按钮转链（就是 v1 的 sanitize 逻辑） */
export const sanitizeStage: ElementParser = (root, ctx) => {
  sanitizeElementInPlace(root, DEFAULT_ALLOWED_TAGS, ctx.stats);
};

/** 常用前处理：抹掉 `<o:p>` 之类 Office 私有标签外壳、去掉零宽字符 */
const officeCleanup: PreParser = (html) =>
  html
    .replace(/<\/?(o:p|w:[a-z]+|v:[a-z]+)[^>]*>/gi, '')
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/[\u200b\ufeff]/g, '');

export function createDefaultPipeline(): ParsePipeline {
  const pipeline = new ParsePipeline();
  pipeline.addPre('office-cleanup', officeCleanup, { priority: -10 });
  pipeline.addDoc('sanitize', sanitizeStage, { priority: 0 });
  return pipeline;
}

/** 全局默认管线；测试与插件都基于它，`app.parse` 是它的一份引用 */
export const defaultParsePipeline = createDefaultPipeline();
