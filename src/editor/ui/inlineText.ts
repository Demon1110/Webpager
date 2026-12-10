/**
 * 画布内直接改字：双击进入，Enter / 失焦提交，Esc 放弃这次输入。
 *
 * 为什么是双击不是单击：单击已经是「选中 + 拖动起点」，改成单击就编辑会把拖拽、
 * 多选、悬浮工具条定位一起废掉；双击在页面编辑器里也是通行约定。
 *
 * 只对「一个文本子节点」的节点开放，外加「还是空的、但标签本来就承文字」的那种
 * （空 `p` / `h1` / `span` / `button` 双击就该能写字，提交时补一个文本子节点）。
 * 模型里文本节点是**一个字符串**，没有 `<br>`：含 `<br>` 或嵌套标签的（Tailwind 片段里的标题
 * 就是这样）强行就地改会丢结构，所以那些走右侧「文字」面板。这里只负责 DOM 与键盘，
 * 能不能改由宿主判定。
 */

export interface InlineTextHost {
  canvas: HTMLElement;
  /**
   * 双击命中某个节点：能就地改就返回它的文本子节点，不能返回 null（原因由宿主提示）。
   * `textId` 为空串表示这个节点还没有文本子节点，提交时才建。
   */
  resolve(nodeId: string): { textId: string; text: string } | null;
  /** 提交：入撤销栈（和检查器里的「文字」段同一套入口） */
  commit(nodeId: string, textId: string, value: string): void;
  /** 文字被清空：不提交，提示一句 */
  onEmpty?: () => void;
  /** 就地改字期间动过 DOM（含图标这类内联原子）：收尾时按模型重画一次，别让 DOM 与模型分叉 */
  refresh?: () => void;
}

const EDIT_CLASS = 'wp-inline-edit';

interface Session {
  el: HTMLElement;
  nodeId: string;
  textId: string;
  original: string;
  /** 元素里夹着的内联原子（图标 / 图片）：编辑期间锁住，收尾时按模型重画 */
  atoms: Element[];
  /** 一次编辑一个 controller：收尾时一次性摘掉所有监听 */
  abort: AbortController;
}

/** 换行与不换行空格统一成普通空格：文本模型里没有换行这回事 */
function normalize(text: string): string {
  return text
    .replace(/\u200b/g, '') // 起字用的零宽占位，别写进模型
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function escapeId(id: string): string {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
}

/** 双击位置落光标；拿不到点就用「全选」，至少不让用户再摸一次鼠标 */
function caretAt(el: HTMLElement, x: number, y: number): void {
  const doc = el.ownerDocument;
  const selection = doc.getSelection();
  if (!selection) return;
  const range = (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(x, y);
  if (range && el.contains(range.startContainer)) {
    selection.removeAllRanges();
    selection.addRange(range);
    return;
  }
  const all = doc.createRange();
  all.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(all);
}

const ATOM_TAG = /^(svg|img)$/i;

/** 元素自己带着一段文字（不靠子元素）：用来判断双击图标时该不该顺着父级改字 */
function hasOwnText(el: HTMLElement): boolean {
  return [...el.childNodes].some((child) => child.nodeType === 3 && !!child.textContent?.trim());
}

export function bindInlineText(host: InlineTextHost): () => void {
  let session: Session | null = null;

  const teardown = (): Session | null => {
    const current = session;
    session = null;
    if (!current) return null;
    current.abort.abort();
    current.el.removeAttribute('contenteditable');
    current.el.classList.remove(EDIT_CLASS);
    current.el.removeAttribute('spellcheck');
    for (const atom of current.atoms) atom.removeAttribute('contenteditable');
    return current;
  };

  /** 夹着图标的元素不能直接 `textContent = …`（会把图标一起抹掉），交回宿主重画 */
  const resync = (current: Session): void => {
    if (current.atoms.length) host.refresh?.();
  };

  const commit = (): void => {
    const current = teardown();
    if (!current) return;
    const value = normalize(current.el.textContent ?? '');
    if (!value) {
      // 本来就是空节点、也没写进东西：不算「清空」，别弹提示
      if (!current.original) {
        resync(current);
        return;
      }
      // 清空后元素会塌成 0 高，连点都点不中，等于把这个块弄丢了
      if (current.atoms.length) resync(current);
      else current.el.textContent = current.original;
      host.onEmpty?.();
      return;
    }
    // 没改字也可能动过 DOM（比如把图标一起删了）：重画一次，模型是唯一真身
    if (value === current.original) {
      resync(current);
      return;
    }
    host.commit(current.nodeId, current.textId, value);
  };

  const cancel = (): void => {
    const current = teardown();
    if (!current) return;
    if (current.atoms.length) resync(current);
    else current.el.textContent = current.original;
  };

  const start = (el: HTMLElement, info: { textId: string; text: string }, event: MouseEvent): void => {
    const abort = new AbortController();
    const { signal } = abort;
    session = { el, nodeId: el.dataset.wpId!, textId: info.textId, original: info.text, atoms: [], abort };

    // 夹在文字里的图标 / 图片锁成原子对象：光标进不去、不会被拆成半截，
    // 退格越过它只是把它从 DOM 里删掉（收尾时按模型重画，图标还会回来）。
    const atoms = [...el.children];
    for (const atom of atoms) atom.setAttribute('contenteditable', 'false');
    session.atoms = atoms;

    el.setAttribute('contenteditable', 'true');
    el.setAttribute('spellcheck', 'false');
    el.classList.add(EDIT_CLASS);
    // 只有图标、没有文字的节点里浏览器放不下光标（全是 contenteditable=false 的原子），
    // 塞一个零宽空格当落点；提交前 normalize 会把它去掉，不留进模型。
    const blank = hasOwnText(el) ? null : el.appendChild(el.ownerDocument.createTextNode('\u200b'));
    el.focus({ preventScroll: true });
    if (blank) {
      const doc = el.ownerDocument;
      const selection = doc.getSelection();
      const range = doc.createRange();
      range.setStart(blank, 1);
      range.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(range);
    } else {
      caretAt(el, event.clientX, event.clientY);
    }

    el.addEventListener(
      'keydown',
      (keyEvent) => {
        if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault();
          cancel();
          return;
        }
        if (keyEvent.key === 'Enter' || keyEvent.key === 'Tab') {
          // 文本模型里没有换行，Enter 就是「改完了」；Tab 让焦点照常往下走
          if (keyEvent.key === 'Enter') keyEvent.preventDefault();
          commit();
          return;
        }
        // 打字过程中的 Delete / 方向键不能被编辑器快捷键当成「删节点 / 取消选中」
        keyEvent.stopPropagation();
      },
      { signal }
    );

    el.addEventListener('blur', () => commit(), { signal });

    el.addEventListener(
      'paste',
      (pasteEvent) => {
        // 从网页复制过来的内容带样式和标签，粘贴时只留纯文本
        const text = normalize(pasteEvent.clipboardData?.getData('text/plain') ?? '');
        pasteEvent.preventDefault();
        if (!text) return;
        const selection = el.ownerDocument.getSelection();
        if (!selection?.rangeCount) return;
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const node = el.ownerDocument.createTextNode(text);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      },
      { signal }
    );
  };

  const onDblClick = (event: MouseEvent): void => {
    let hit = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-wp-id]');
    const nodeId0 = hit?.dataset.wpId;
    if (!hit || !nodeId0) return;
    if (ATOM_TAG.test(hit.tagName)) {
      // 点的是夹在文字里的图标：改的应该是旁边那段文字；图标单独躺着就什么都别做
      const parent = hit.parentElement?.closest<HTMLElement>('[data-wp-id]') ?? null;
      if (!parent || !hasOwnText(parent)) return;
      hit = parent;
    }
    const nodeId = hit.dataset.wpId;
    if (!nodeId) return;
    // 正在编辑时双击 = 选词，不上手
    if (session?.el === hit) {
      event.preventDefault();
      return;
    }
    commit();
    const info = host.resolve(nodeId);
    if (!info) return;
    event.preventDefault();
    event.stopPropagation();
    // 双击前那两次 click 都会触发重绘，元素可能已经换了，按 id 重新取
    const el = host.canvas.querySelector<HTMLElement>(`[data-wp-id="${escapeId(nodeId)}"]`);
    if (!el) return;
    start(el, info, event);
  };

  host.canvas.addEventListener('dblclick', onDblClick);
  return () => {
    cancel();
    host.canvas.removeEventListener('dblclick', onDblClick);
  };
}