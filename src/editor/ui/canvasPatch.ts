/**
 * 画布增量更新（P10）：结构不变时只改动了的那几个节点，而不是整块 `innerHTML`。
 *
 * 背景：`renderNode` 每次把整页序列化成字符串，画布拿到新串就 `canvas.innerHTML = html`。
 * 大文档（上千节点）每敲一个字都重建整棵树，代价是三重的：
 * 1. 布局与绘制全量重算（几万次 DOM 节点创建/销毁）；
 * 2. 焦点丢失——正在 `contenteditable` 里输入的光标直接没了；
 * 3. 正在播放的媒体、`<details>` 展开态、滚动位置全部归零。
 *
 * 做法：把新 HTML 解析到游离的 `<template>` 里，和画布现有 DOM **按 `data-wp-id` 对齐**，
 * 逐节点比对「标签 + 属性 + 直接文本」，只有真正变了的地方才写回。
 * 结构对不上（节点被增删、id 重排、标签换了）就退回整块替换——宁可慢，不可错。
 *
 * 为什么不做更聪明的「keyed diff」：节点树的真相在 `project`，这里只是投影同步，
 * 目标是「少写 DOM」，不是「成为通用虚拟 DOM」。
 */

export interface CanvasPatchResult {
  /** `full` = 整块替换；`targeted` = 只改了部分节点 */
  mode: 'full' | 'targeted';
  /** 被整体替换的元素数（含子树） */
  replaced: number;
  /** 原地更新（属性 / 文本）的元素数 */
  updated: number;
  /** 复用的元素数 */
  reused: number;
}

const NODE_ID_ATTR = 'data-wp-id';

function idOf(el: Element): string | null {
  return el.getAttribute(NODE_ID_ATTR);
}

/** 同步属性：多的删、少的加、不同的改；`data-wp-id` 相同就不用动 */
function syncAttributes(oldEl: Element, newEl: Element): boolean {
  let changed = false;
  for (const attr of Array.from(oldEl.attributes)) {
    if (!newEl.hasAttribute(attr.name)) {
      oldEl.removeAttribute(attr.name);
      changed = true;
    }
  }
  for (const attr of Array.from(newEl.attributes)) {
    if (oldEl.getAttribute(attr.name) !== attr.value) {
      oldEl.setAttribute(attr.name, attr.value);
      changed = true;
    }
  }
  return changed;
}

/** 叶子文本：两边都没有元素子节点时，直接换 text 内容 */
function syncText(oldEl: Element, newEl: Element): boolean {
  if (oldEl.childElementCount > 0 || newEl.childElementCount > 0) return false;
  if (oldEl.textContent === newEl.textContent) return false;
  oldEl.textContent = newEl.textContent;
  return true;
}

interface Counter {
  replaced: number;
  updated: number;
  reused: number;
}

function patchElement(oldEl: Element, newEl: Element, counter: Counter): void {
  // 标签换了：这一支只能整块换（属性对不上，子节点语义也不保证一致）
  if (oldEl.tagName !== newEl.tagName) {
    oldEl.replaceWith(newEl.cloneNode(true));
    counter.replaced += 1;
    return;
  }

  let touched = syncAttributes(oldEl, newEl);
  if (syncText(oldEl, newEl)) touched = true;

  const structurallySame = patchChildren(oldEl, newEl, counter);
  if (!structurallySame) {
    // 子结构对不上：整个元素换成新的（此时不再算 reused）
    oldEl.replaceWith(newEl.cloneNode(true));
    counter.replaced += 1;
    return;
  }
  if (touched) counter.updated += 1;
  else counter.reused += 1;
}

/**
 * 对齐两个孩子列表。
 * @returns 是否对齐成功（false = 结构不一致，调用方整块替换）
 */
function patchChildren(oldParent: Element, newParent: Element, counter: Counter): boolean {
  const oldChildren = Array.from(oldParent.childNodes);
  const newChildren = Array.from(newParent.childNodes);

  // 有 id 的元素先建索引；重复 id 视为结构异常
  const byId = new Map<string, Element>();
  for (const child of oldChildren) {
    if (child.nodeType !== 1) continue;
    const id = idOf(child as Element);
    if (!id) continue;
    if (byId.has(id)) return false;
    byId.set(id, child as Element);
  }

  let cursor = 0;
  for (const newChild of newChildren) {
    if (newChild.nodeType === 1) {
      const newEl = newChild as Element;
      const id = idOf(newEl);
      const oldEl = id ? byId.get(id) : undefined;
      if (oldEl) {
        byId.delete(id!);
        // 顺序错位（例如插入到中间）：先把它挪到游标位置，再原地更新
        const currentAt = oldParent.childNodes[cursor];
        if (currentAt !== oldEl) oldParent.insertBefore(oldEl, currentAt ?? null);
        patchElement(oldEl, newEl, counter);
        cursor += 1;
        continue;
      }
      // 新节点：插到游标处
      oldParent.insertBefore(newEl.cloneNode(true), oldParent.childNodes[cursor] ?? null);
      counter.replaced += 1;
      cursor += 1;
      continue;
    }

    // 文本 / 注释节点：按住位置比
    const current = oldParent.childNodes[cursor];
    if (current && current.nodeType === newChild.nodeType) {
      if (current.nodeValue !== newChild.nodeValue) {
        current.nodeValue = newChild.nodeValue;
        counter.updated += 1;
      }
      cursor += 1;
      continue;
    }
    // 类型对不上 → 结构不一致
    return false;
  }

  // 多出来的旧节点（没被复用）删掉
  const stale = Array.from(oldParent.childNodes).slice(cursor);
  if (stale.length) {
    for (const node of stale) node.remove();
    counter.updated += 1;
  }
  return true;
}

/**
 * 把 `html` 增量地同步到 `canvas`。
 *
 * 调用方负责「新串是否等于旧串」的判断；本函数只在确实有变化时被调用。
 */
export function patchCanvas(canvas: HTMLElement, html: string): CanvasPatchResult {
  const counter: Counter = { replaced: 0, updated: 0, reused: 0 };
  const template = canvas.ownerDocument.createElement('template');
  template.innerHTML = html;

  // 顶层：只有当「画布已经有一份渲染结果，且顶层元素数量/类型一致」时才增量
  const nextTop = Array.from(template.content.childNodes);
  const oldTop = Array.from(canvas.childNodes);
  const sameShape =
    nextTop.length === oldTop.length &&
    nextTop.every((node, index) => node.nodeType === oldTop[index]?.nodeType);

  if (!sameShape) {
    canvas.replaceChildren(...nextTop.map((node) => node.cloneNode(true)));
    return { mode: 'full', replaced: nextTop.length, updated: 0, reused: 0 };
  }

  for (let index = 0; index < nextTop.length; index += 1) {
    const oldNode = oldTop[index];
    const nextNode = nextTop[index];
    if (nextNode.nodeType === 1) {
      patchElement(oldNode as Element, nextNode as Element, counter);
    } else if (oldNode.nodeValue !== nextNode.nodeValue) {
      oldNode.nodeValue = nextNode.nodeValue;
      counter.updated += 1;
    }
  }

  return { mode: 'targeted', ...counter };
}