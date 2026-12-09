/**
 * 样式注入（lib 分发的关键一环）。
 *
 * 三种接入方式，宿主挑一种：
 *
 * 1. `injectEditorStyles()` —— 一行搞定，`<style data-wp-style>` 插进 head，幂等；
 * 2. `import '@demon1110/webpager/style.css'` —— 走打包器 / `<link>`，由宿主决定加载时机；
 * 3. `createEditor(..., { injectStyles: true })` —— 组合前两者，最省心。
 *
 * 为什么用 `?inline`：UMD 直出（`<script src>` 引一个文件）时没有打包器去处理
 * `import './x.css'`，把 CSS 编成字符串跟着 JS 走才不会「引了 JS 但界面全裸」。
 */
import editorCss from '../editor/styles/editor.css?inline';
import scrollbarCss from '../editor/styles/scrollbars.css?inline';

const STYLE_ID = 'webpager-styles';

/** 已注入的样式表（幂等：重复调用不会堆标签） */
export function injectEditorStyles(doc: Document = document): HTMLStyleElement | null {
  if (!doc?.head) return null;
  const existing = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (existing) return existing;
  const tag = doc.createElement('style');
  tag.id = STYLE_ID;
  tag.dataset.wpStyle = 'core';
  tag.textContent = `${editorCss}\n${scrollbarCss}`;
  doc.head.append(tag);
  return tag;
}

/** 移除注入的样式（SPA 路由卸载、微前端子应用销毁时用） */
export function removeEditorStyles(doc: Document = document): void {
  doc?.getElementById(STYLE_ID)?.remove();
}

/** 需要自己拼 `<style>` 或做 SSR 内联时直接拿原文 */
export function editorStyleText(): string {
  return `${editorCss}\n${scrollbarCss}`;
}