/**
 * 编辑器外壳（三栏工作台）：片段库 / 画布 / 检查器。
 * 所有写操作都过 `applyCommand()`；画布是节点树的投影，不反向读 DOM。
 */
import { importBitmapFile, importSvgFile } from './assets/importAsset';
import { applyCommand, undoCommand, type Command, type Patch } from './commands/patch';
import { DragController, type DragPayload } from './dnd/dragController';
import { exportProject, zipExport } from './export/exportProject';
import { createFragmentFromHtml } from './fragments/createFromHtml';
import { addCustomFragment, loadCustomFragments, removeCustomFragment } from './fragments/customStore';
import { allFragments, BASIC_COMPONENTS, BUILTIN_FRAGMENTS, fragmentIds, fragmentsCss, getCustomFragments, getFragment, setCustomFragments } from './fragments/registry';
import { collectFingerprint } from './geometry/fingerprint';
import {
    createElementNode,
    createEmptyProject,
    createPageNode,
    findNode,
    newNavItemId,
    newNodeId,
    newPageId,
    pathOf,
    resolvePath
} from './model/project';
import type { AssetMeta, ElementNode, NavItem, Node, Page, Project, PropValue, SpacingToken, StyleIntent } from './model/types';
import { collectClassNames, renderNode, type RenderContext } from './render/renderNode';
import { downloadProject, importProject, projectFileName } from './storage/projectIO';
import { ProjectStorage } from './storage/projectStorage';
import { baseCss } from './styles/base';
import { mountTailwindRuntime, type TailwindRuntimeHandle } from './tailwind/runtime';
import { validate } from './validate/validators';

const SPACING_OPTIONS: { value: SpacingToken; label: string }[] = [
  { value: 'none', label: '无' },
  { value: 'xs', label: 'XS · 4' },
  { value: 'sm', label: 'SM · 8' },
  { value: 'md', label: 'MD · 16' },
  { value: 'lg', label: 'LG · 24' },
  { value: 'xl', label: 'XL · 40' }
];

const SWATCHES = ['#134e4a', '#0f766e', '#0d9488', '#14b8a6', '#ea580c', '#dc2626', '#475569', '#ffffff'];

const VIEWPORT_PRESETS = [
  { label: '自适应', value: 0 },
  { label: '375', value: 375 },
  { label: '768', value: 768 },
  { label: '1024', value: 1024 },
  { label: '1280', value: 1280 }
];

type HistoryEntry =
  | { kind: 'node'; pageId: string; command: Command; inverse: Command }
  | { kind: 'nav'; before: NavItem[]; after: NavItem[] }
  | { kind: 'pages'; before: Page[]; after: Page[] };

export class EditorApp {
  private project: Project;
  private selectedPageId: string;
  private selectedId: string | null = null;
  private history: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private readonly runtime: TailwindRuntimeHandle;
  private readonly storage = new ProjectStorage();
  private readonly assetBytes = new Map<string, Uint8Array>();
  private readonly drag: DragController;
  private viewport = 0;

  private readonly canvas: HTMLElement;
  private readonly inspector: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;

  constructor(private readonly root: HTMLElement, project: Project) {
    this.project = project;
    this.selectedPageId = project.pages[0].id;
    setCustomFragments(loadCustomFragments());
    this.root.innerHTML = this.shell();
    this.canvas = this.must<HTMLElement>('#wp-canvas');
    this.inspector = this.must<HTMLElement>('#wp-inspector');
    this.statusEl = this.must<HTMLElement>('#wp-status');
    this.undoBtn = this.must<HTMLButtonElement>('#wp-undo');
    this.redoBtn = this.must<HTMLButtonElement>('#wp-redo');

    injectBaseCss(document);
    this.runtime = mountTailwindRuntime(document);
    this.drag = new DragController({
      canvas: this.canvas,
      groupOf: (nodeId) => {
        const node = this.nodeOf(nodeId);
        return node?.kind === 'element' && node.fragment ? getFragment(node.fragment.id)?.group ?? 'inline' : 'inline';
      },
      pathOf: (nodeId) => this.pathOf(nodeId),
      findNode: (nodeId) => this.nodeOf(nodeId),
      onDrop: (payload, target) => this.drop(payload, target),
      onDragStateChange: (active) => {
        this.canvas.dataset.dragging = String(active);
      }
    });

    this.bindChrome();
    this.renderRail();
    this.render();
    void this.restore();
  }

  // ---------- 基础 ----------

  private page(): Page {
    return this.project.pages.find((page) => page.id === this.selectedPageId) ?? this.project.pages[0];
  }

  private nodeOf(id: string): Node | null {
    return findNode(this.page().root, id);
  }

  private pathOf(id: string): string[] | null {
    return pathOf(this.page().root, id);
  }

  private must<T extends Element>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) throw new Error(`missing ${selector}`);
    return el;
  }

  // ---------- 外壳 ----------

  private shell(): string {
    return `
    <div class="wp-header">
      <span class="wp-brand"><span class="wp-brand-mark">W</span>Webpager</span>
      <input id="wp-project-name" class="wp-project-name" aria-label="工程名称" value="${escapeAttr(this.project.name)}">
      <span id="wp-status" class="wp-status">已保存</span>
      <span class="wp-header-spacer"></span>
      <div class="wp-actions">
        <button id="wp-undo" class="wp-icon-btn" type="button" aria-label="撤销" title="撤销 ⌘Z">${ICON.undo}</button>
        <button id="wp-redo" class="wp-icon-btn" type="button" aria-label="重做" title="重做 ⇧⌘Z">${ICON.redo}</button>
        <button id="wp-paste" class="wp-btn" type="button">${ICON.paste} 粘贴建片段</button>
        <button id="wp-import" class="wp-btn" type="button">${ICON.upload} 导入工程</button>
        <button id="wp-save-json" class="wp-btn" type="button">${ICON.download} 导出工程</button>
        <button id="wp-fingerprint" class="wp-btn" type="button">${ICON.target} 几何指纹</button>
        <button id="wp-export" class="wp-btn wp-btn--primary" type="button">${ICON.package} 导出站点</button>
      </div>
    </div>

    <aside class="wp-rail">
      <h2 class="wp-rail-title">片段库 <span class="wp-rail-hint" id="wp-frag-count"></span></h2>
      <input id="wp-search" class="wp-search" type="search" placeholder="搜索片段…" aria-label="搜索片段">
      <button class="wp-btn wp-btn--ghost wp-rail-add" type="button" id="wp-rail-paste">＋ 粘贴 HTML 建片段</button>
      <div id="wp-frag-list" class="wp-frag-list"></div>
    </aside>

    <main class="wp-stage">
      <div class="wp-stage-bar">
        <div class="wp-pages" id="wp-pages" role="tablist" aria-label="页面"></div>
        <div class="wp-seg" role="group" aria-label="画布宽度">
          ${VIEWPORT_PRESETS.map(
            (preset) => `<button type="button" data-viewport="${preset.value}" aria-pressed="${preset.value === 0}">${preset.label}</button>`
          ).join('')}
        </div>
        <span class="wp-stage-bar-spacer"></span>
        <span class="wp-chip" id="wp-canvas-meta">0 节点</span>
        <span class="wp-chip" id="wp-class-meta">0 类名</span>
      </div>
      <div class="wp-stage-scroll">
        <div class="wp-canvas-frame" id="wp-canvas-frame">
          <div class="wp-canvas wp-page" id="wp-canvas"></div>
        </div>
      </div>
    </main>

    <aside class="wp-inspector" id="wp-inspector"></aside>
    <input id="wp-file-json" type="file" accept=".json,application/json" hidden>
    <input id="wp-file-image" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden>`;
  }

  private bindChrome(): void {
    this.must<HTMLInputElement>('#wp-project-name').addEventListener('change', (event) => {
      const value = (event.target as HTMLInputElement).value.trim();
      this.project.name = value || '未命名站点';
      this.persist();
      this.setStatus('已保存');
    });

    this.undoBtn.addEventListener('click', () => this.undo());
    this.redoBtn.addEventListener('click', () => this.redo());

    // 片段：点击插入到根末尾；指针拖动作为补充
    this.must<HTMLElement>('#wp-frag-list').addEventListener('pointerdown', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('[data-frag-del]')) return;
      const card = target.closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      const fragmentId = card.dataset.fragment!;
      event.preventDefault();
      this.drag.start(event, { kind: 'fragment', fragmentId });
    });
    this.must<HTMLElement>('#wp-frag-list').addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      const del = target.closest<HTMLElement>('[data-frag-del]');
      if (del) {
        event.stopPropagation();
        this.deleteCustomFragment(del.dataset.fragDel!);
        return;
      }
      const card = target.closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      this.insertFragment(card.dataset.fragment!, this.page().root.id, undefined);
    });
    this.must<HTMLElement>('#wp-frag-list').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const card = (event.target as HTMLElement).closest<HTMLElement>('[data-fragment]');
      if (!card) return;
      event.preventDefault();
      this.insertFragment(card.dataset.fragment!, this.page().root.id, undefined);
    });

    this.must<HTMLButtonElement>('#wp-paste').addEventListener('click', () => this.openPasteDialog());
    this.must<HTMLButtonElement>('#wp-rail-paste').addEventListener('click', () => this.openPasteDialog());

    this.must<HTMLInputElement>('#wp-search').addEventListener('input', (event) => {
      this.applyFragFilter((event.target as HTMLInputElement).value);
    });

    this.root.querySelectorAll<HTMLElement>('[data-viewport]').forEach((button) => {
      button.addEventListener('click', () => {
        this.viewport = Number(button.dataset.viewport);
        for (const sibling of this.root.querySelectorAll<HTMLElement>('[data-viewport]')) {
          sibling.setAttribute('aria-pressed', String(sibling === button));
        }
        const frame = this.must<HTMLElement>('#wp-canvas-frame');
        frame.style.maxWidth = this.viewport ? `${this.viewport}px` : '100%';
      });
    });

    this.canvas.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-wp-id]');
      this.selectedId = target?.dataset.wpId ?? null;
      this.render();
    });

    // 画布内移动：Alt + 拖动
    this.canvas.addEventListener('pointerdown', (event) => {
      if (!event.altKey) return;
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-wp-id]');
      if (!target) return;
      event.preventDefault();
      this.selectedId = target.dataset.wpId!;
      this.drag.start(event, { kind: 'node', nodeId: target.dataset.wpId! });
    });

    this.must<HTMLButtonElement>('#wp-export').addEventListener('click', () => void this.exportSite());
    this.must<HTMLButtonElement>('#wp-save-json').addEventListener('click', () => {
      downloadBlob(downloadProject(this.project), projectFileName(this.project));
      this.toast('工程 JSON 已导出');
    });
    this.must<HTMLButtonElement>('#wp-fingerprint').addEventListener('click', () => void this.runFingerprint());

    const jsonInput = this.must<HTMLInputElement>('#wp-file-json');
    this.must<HTMLButtonElement>('#wp-import').addEventListener('click', () => jsonInput.click());
    jsonInput.addEventListener('change', async () => {
      const file = jsonInput.files?.[0];
      jsonInput.value = '';
      if (!file) return;
      const result = importProject(await file.text());
      if (!result.ok) {
        this.drawer('导入失败', [{ title: result.code, body: result.message, tone: 'error' }]);
        return;
      }
      this.project = result.project;
      this.selectedId = null;
      this.history = [];
      this.future = [];
      this.must<HTMLInputElement>('#wp-project-name').value = this.project.name;
      this.persist();
      this.render();
      this.toast('工程已导入');
    });

    const imageInput = this.must<HTMLInputElement>('#wp-file-image');
    imageInput.addEventListener('change', async () => {
      const file = imageInput.files?.[0];
      imageInput.value = '';
      if (!file) return;
      try {
        const imported = file.type === 'image/svg+xml' ? importSvgFile(file) : await importBitmapFile(file);
        this.addAsset(imported.meta, imported.blob);
      } catch (error) {
        this.drawer('图片导入失败', [{ title: String(error), body: '单图上限 20MB，位图统一转 webp。', tone: 'error' }]);
      }
    });

    window.addEventListener('keydown', (event) => {
      const meta = event.ctrlKey || event.metaKey;
      if (meta && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.shiftKey ? this.redo() : this.undo();
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && this.selectedId) {
        const active = document.activeElement;
        if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
        event.preventDefault();
        this.removeNode(this.selectedId);
      }
      if (event.key === 'Escape') {
        this.selectedId = null;
        this.render();
      }
    });
  }

  // ---------- 持久化 ----------

  private async restore(): Promise<void> {
    const saved = await this.storage.load();
    if (saved) {
      this.project = saved;
      this.must<HTMLInputElement>('#wp-project-name').value = saved.name;
      this.render();
      this.toast('已恢复上次编辑');
    }
    this.setStatus(this.storage.state.mode === 'memory' ? '仅内存' : '已保存', this.storage.state.mode === 'memory' ? 'error' : undefined);
  }

  private persist(): void {
    this.project.updatedAt = new Date().toISOString();
    this.storage.schedule(this.project);
    this.setStatus('编辑中', 'dirty');
    window.setTimeout(() => {
      if (this.storage.state.error) this.setStatus('存档失败 · 仅内存', 'error');
      else this.setStatus('已保存');
    }, 700);
  }

  // ---------- 提交 ----------

  private commit(label: string, patches: Patch[]): void {
    const pageId = this.page().id;
    const command: Command = { id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label, patches };
    const result = applyCommand(this.project, command, pageId);
    this.project = result.project;
    this.history.push({ kind: 'node', pageId, command, inverse: result.inverse });
    this.future = [];
    this.persist();
    this.render();
  }

  /** 导航与页面级改动：整段快照入栈，撤销同样可逆 */
  private commitSnapshot(kind: 'nav' | 'pages', mutate: () => void, keepInspector = false): void {
    if (kind === 'nav') {
      const before = structuredClone(this.project.nav);
      mutate();
      const after = structuredClone(this.project.nav);
      this.history.push({ kind: 'nav', before, after });
    } else {
      const before = structuredClone(this.project.pages);
      mutate();
      if (!this.project.pages.some((page) => page.id === this.selectedPageId)) {
        this.selectedPageId = this.project.pages[0].id;
      }
      const after = structuredClone(this.project.pages);
      this.history.push({ kind: 'pages', before, after });
    }
    this.future = [];
    this.persist();
    if (keepInspector) this.renderCanvas();
    else this.render();
  }

  private undo(): void {
    const entry = this.history.pop();
    if (!entry) return;
    this.applyHistory(entry, 'undo');
    this.future.push(entry);
    this.persist();
    this.render();
  }

  private redo(): void {
    const entry = this.future.pop();
    if (!entry) return;
    this.applyHistory(entry, 'redo');
    this.history.push(entry);
    this.persist();
    this.render();
  }

  private applyHistory(entry: HistoryEntry, direction: 'undo' | 'redo'): void {
    if (entry.kind === 'node') {
      this.project =
        direction === 'undo'
          ? undoCommand(this.project, entry.inverse, entry.pageId)
          : applyCommand(this.project, entry.command, entry.pageId).project;
      return;
    }
    if (entry.kind === 'nav') {
      this.project.nav = structuredClone(direction === 'undo' ? entry.before : entry.after);
      return;
    }
    this.project.pages = structuredClone(direction === 'undo' ? entry.before : entry.after);
    if (!this.project.pages.some((page) => page.id === this.selectedPageId)) {
      this.selectedPageId = this.project.pages[0].id;
      this.selectedId = null;
    }
  }

  // ---------- 操作 ----------

  private insertFragment(fragmentId: string, containerId: string, slot: string | undefined, index?: number): void {
    const fragment = getFragment(fragmentId);
    if (!fragment) return;
    const props: Record<string, PropValue> = {};
    for (const spec of fragment.params) {
      if (spec.default !== undefined) props[spec.key] = spec.default;
      else if (spec.type === 'boolean') props[spec.key] = false;
      else if (spec.type === 'number') props[spec.key] = spec.min ?? 1;
      else props[spec.key] = '';
    }
    const slots: Record<string, Node[]> = {};
    for (const spec of fragment.slots) slots[spec.name] = [];

    const node = createElementNode('div', {
      fragment: { id: fragmentId },
      props,
      slots,
      children: [],
      attrs: {}
    });
    const parentPath = this.pathOf(containerId);
    if (!parentPath) return;
    this.commit(`插入 ${fragment.name}`, [
      { op: 'insert', path: parentPath, slot, index, after: node }
    ]);
    this.selectedId = node.id;
    this.render();
  }

  private drop(payload: DragPayload, target: { parentPath: string[]; index: number; slot?: string }): void {
    const containerId = target.parentPath.at(-1);
    if (!containerId) return;
    if (payload.kind === 'fragment' && payload.fragmentId) {
      this.insertFragment(payload.fragmentId, containerId, target.slot, target.index);
      return;
    }
    if (payload.kind === 'node' && payload.nodeId && payload.nodeId !== containerId) {
      const location = this.locationOf(payload.nodeId);
      if (!location) return;
      this.commit('移动节点', [
        {
          op: 'move',
          path: target.parentPath,
          slot: target.slot,
          fromSlot: location.slot,
          before: { parentId: location.parentId, index: location.index },
          after: { parentId: containerId, index: target.index }
        }
      ]);
    }
  }

  /** 节点在父级中的位置：父节点 id + 插槽名 + 下标 */
  private locationOf(nodeId: string): { parentId: string; slot?: string; index: number } | null {
    const visit = (node: Node): { parentId: string; slot?: string; index: number } | null => {
      if (node.kind === 'text') return null;
      const childIndex = (node.children ?? []).findIndex((child) => child.id === nodeId);
      if (childIndex >= 0) return { parentId: node.id, index: childIndex };
      for (const [name, list] of Object.entries(node.slots ?? {})) {
        const index = list.findIndex((child) => child.id === nodeId);
        if (index >= 0) return { parentId: node.id, slot: name, index };
      }
      for (const child of node.children ?? []) {
        const hit = visit(child);
        if (hit) return hit;
      }
      for (const list of Object.values(node.slots ?? {})) {
        for (const child of list) {
          const hit = visit(child);
          if (hit) return hit;
        }
      }
      return null;
    };
    return visit(this.page().root);
  }

  private removeNode(nodeId: string): void {
    if (nodeId === this.page().root.id) return;
    const path = this.pathOf(nodeId);
    const location = this.locationOf(nodeId);
    const node = this.nodeOf(nodeId);
    if (!path || !location || !node) return;
    this.commit('删除节点', [{ op: 'remove', path, slot: location.slot, index: location.index, before: structuredClone(node) }]);
    this.selectedId = null;
    this.render();
  }

  private updateNode(nodeId: string, mutate: (node: ElementNode) => void): void {
    const node = this.nodeOf(nodeId);
    if (!node || node.kind !== 'element') return;
    const clone = structuredClone(node);
    mutate(clone);
    const path = this.pathOf(nodeId);
    if (!path) return;
    this.commit('编辑节点', [{ op: 'replace', path, after: clone }]);
  }

  private addAsset(meta: AssetMeta, blob: Blob | null): void {
    this.project.assets[meta.id] = meta;
    if (blob) {
      void blob.arrayBuffer().then((buffer) => this.assetBytes.set(meta.id, new Uint8Array(buffer)));
    }
    const parent = this.selectedId && this.nodeOf(this.selectedId)?.kind === 'element' ? this.selectedId : this.page().root.id;
    const image = createElementNode('img', {
      attrs: { src: '', alt: meta.alt },
      classList: ['w-full', 'object-cover'],
      assetId: meta.id,
      children: []
    });
    const path = this.pathOf(parent);
    if (path) this.commit('插入图片', [{ op: 'insert', path, after: image }]);
    this.selectedId = image.id;
    this.render();
    this.toast('图片已加入素材');
  }

  // ---------- 渲染 ----------

  private render(): void {
    this.renderCanvas();
    this.renderInspector();
  }

  /** 只重绘画布与页面标签，保留检查器 DOM（导航编辑时避免输入框失焦） */
  private renderCanvas(): void {
    const page = this.page();
    const overrides = new Map<string, string[]>();
    const ctx: RenderContext = { mode: 'editor', nav: this.project.nav, assets: this.project.assets, overrides };
    this.canvas.innerHTML = page.root.children?.length
      ? renderNode(page.root, ctx)
      : `<div class="wp-canvas-empty">从左侧拖一个片段到这里开始搭建页面</div>`;
    this.runtime.ensure(collectClassNames(page.root));

    if (this.selectedId) {
      const el = this.canvas.querySelector<HTMLElement>(`[data-wp-id="${cssEscape(this.selectedId)}"]`);
      el?.classList.add('wp-selected');
    }

    this.must<HTMLElement>('#wp-canvas-meta').textContent = `${countNodes(page.root)} 节点`;
    this.must<HTMLElement>('#wp-class-meta').textContent = `${this.runtime.size} 类名`;
    this.undoBtn.disabled = this.history.length === 0;
    this.redoBtn.disabled = this.future.length === 0;
    this.renderPages();
  }

  // ---------- 片段库（内置 + 自建） ----------

  private renderRail(): void {
    const host = this.must<HTMLElement>('#wp-frag-list');
    const custom = getCustomFragments();
    const card = (fragment: { id: string; name: string; group: string; params: unknown[]; slots: unknown[] }, removable: boolean) => `
      <div class="wp-frag" data-fragment="${fragment.id}" role="button" tabindex="0" title="拖到画布，或点击插入">
        <span class="wp-frag-thumb">${iconOf(fragment.group)}</span>
        <span class="wp-frag-body">
          <span class="wp-frag-name">${escapeHtml(fragment.name)}</span>
          <span class="wp-frag-meta">${escapeHtml(fragment.group)} · ${fragment.params.length} 参数${
            fragment.slots.length ? ` · ${fragment.slots.length} 插槽` : ''
          }</span>
        </span>
        ${removable ? `<button class="wp-frag-del" type="button" data-frag-del="${fragment.id}" aria-label="删除片段 ${escapeAttr(fragment.name)}">×</button>` : ''}
      </div>`;

    const tile = (fragment: { id: string; name: string; category: string }) => `
      <div class="wp-comp" data-fragment="${fragment.id}" data-cat="${fragment.category}" role="button" tabindex="0" title="点击插入，或拖到画布">
        <span class="wp-comp-ico">${iconOf(fragment.category)}</span>
        <span class="wp-comp-name">${escapeHtml(fragment.name)}</span>
      </div>`;

    const categories = [...new Set(BASIC_COMPONENTS.map((component) => component.category))];

    host.innerHTML = `
      <section class="wp-rail-sec">
        <div class="wp-rail-group">基础组件 <span class="wp-chip">${BASIC_COMPONENTS.length}</span></div>
        <div class="wp-comp-grid">
          ${categories
            .map(
              (category) => `
            <div class="wp-comp-cat" data-cat-label="${category}">${category}</div>
            ${BASIC_COMPONENTS.filter((component) => component.category === category)
              .map((component) => tile(component))
              .join('')}`
            )
            .join('')}
        </div>
      </section>

      <section class="wp-rail-sec">
        <div class="wp-rail-group">内置片段 <span class="wp-chip">${BUILTIN_FRAGMENTS.length}</span></div>
        ${BUILTIN_FRAGMENTS.map((fragment) => card(fragment, false)).join('')}
      </section>

      <section class="wp-rail-sec">
        <div class="wp-rail-group">自建片段 <span class="wp-chip">${custom.length}</span></div>
        ${
          custom.length
            ? custom.map((fragment) => card(fragment, true)).join('')
            : '<p class="wp-frag-empty">把 Tailblocks 的 HTML 粘进来，就能存成自己的片段。</p>'
        }
      </section>`;

    this.must<HTMLElement>('#wp-frag-count').textContent = `${allFragments().length} 个`;
    const search = this.root.querySelector<HTMLInputElement>('#wp-search');
    if (search?.value) this.applyFragFilter(search.value);
  }

  private applyFragFilter(raw: string): void {
    const keyword = raw.trim().toLowerCase();
    for (const card of this.root.querySelectorAll<HTMLElement>('[data-fragment]')) {
      const fragment = getFragment(card.dataset.fragment!);
      const hit = !keyword || `${fragment?.name ?? ''} ${fragment?.group ?? ''} ${fragment?.id ?? ''} ${card.dataset.cat ?? ''}`.toLowerCase().includes(keyword);
      card.style.display = hit ? '' : 'none';
    }
    // 分类标题与整段在小类无命中时一并收起，避免留下空壳
    for (const label of this.root.querySelectorAll<HTMLElement>('[data-cat-label]')) {
      const category = label.dataset.catLabel!;
      const visible = [...this.root.querySelectorAll<HTMLElement>(`[data-cat="${category}"]`)].some((tile) => tile.style.display !== 'none');
      label.style.display = visible ? '' : 'none';
    }
    for (const section of this.root.querySelectorAll<HTMLElement>('.wp-rail-sec')) {
      const visible = [...section.querySelectorAll<HTMLElement>('[data-fragment]')].some((card) => card.style.display !== 'none');
      section.style.display = visible ? '' : 'none';
    }
  }

  private countFragmentUsage(fragmentId: string): number {
    let total = 0;
    const visit = (node: Node) => {
      if (node.kind === 'text') return;
      if (node.fragment?.id === fragmentId) total += 1;
      for (const child of node.children ?? []) visit(child);
      for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
    };
    for (const page of this.project.pages) visit(page.root);
    return total;
  }

  private deleteCustomFragment(fragmentId: string): void {
    const used = this.countFragmentUsage(fragmentId);
    if (used > 0) {
      this.toast(`还有 ${used} 个实例在用这个片段，先把实例删掉`);
      return;
    }
    const list = removeCustomFragment(fragmentId);
    setCustomFragments(list);
    this.renderRail();
    this.toast('已从片段库移除');
  }

  private openPasteDialog(): void {
    document.querySelector('.wp-modal-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'wp-modal-overlay';
    overlay.innerHTML = `
      <div class="wp-modal" role="dialog" aria-modal="true" aria-labelledby="wp-paste-title">
        <header class="wp-modal-head">
          <div>
            <h2 id="wp-paste-title">粘贴 HTML 建片段</h2>
            <p class="wp-modal-hint">从 tailblocks.cc 这类站点复制整段 HTML：脚本 / style / iframe 会被剥离，必须是<strong>单一根元素</strong>；写 <code>{{param.xxx}}</code> 会变成可编辑参数。</p>
          </div>
          <button class="wp-icon-btn" type="button" data-close aria-label="关闭">×</button>
        </header>
        <div class="wp-modal-body">
          <div class="wp-row">
            <label class="wp-field"><span>片段名称</span>
              <input class="wp-input" id="wp-paste-name" placeholder="例如：定价区" maxlength="24"></label>
            <label class="wp-field"><span>分组</span>
              <select class="wp-select" id="wp-paste-group">
                <option value="content">content</option>
                <option value="nav">nav</option>
                <option value="media">media</option>
                <option value="custom">custom</option>
              </select></label>
          </div>
          <label class="wp-field"><span>HTML</span>
            <textarea class="wp-textarea wp-paste-area" id="wp-paste-html" placeholder="&lt;section class=&quot;bg-teal-50 px-6 py-20&quot;&gt;…&lt;/section&gt;"></textarea></label>
          <div class="wp-paste-msg" id="wp-paste-msg"></div>
        </div>
        <footer class="wp-modal-actions">
          <button class="wp-btn" type="button" data-close>取消</button>
          <button class="wp-btn" type="button" id="wp-paste-save">仅存入片段库</button>
          <button class="wp-btn wp-btn--primary" type="button" id="wp-paste-insert">存入并插入画布</button>
        </footer>
      </div>`;

    const close = () => overlay.remove();
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });
    overlay.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
    document.body.append(overlay);

    const nameInput = overlay.querySelector<HTMLInputElement>('#wp-paste-name')!;
    const groupSelect = overlay.querySelector<HTMLSelectElement>('#wp-paste-group')!;
    const htmlInput = overlay.querySelector<HTMLTextAreaElement>('#wp-paste-html')!;
    const msg = overlay.querySelector<HTMLElement>('#wp-paste-msg')!;
    nameInput.focus();

    const submit = (insert: boolean) => {
      const result = createFragmentFromHtml({
        name: nameInput.value || '未命名片段',
        group: groupSelect.value,
        html: htmlInput.value
      });
      if (!result.ok) {
        const stats = result.sanitize
          ? `剥离脚本 ${result.sanitize.removedScripts} · 标签 ${result.sanitize.removedTags} · 属性 ${result.sanitize.removedAttrs}`
          : '';
        msg.innerHTML = `<span class="wp-chip wp-chip--error">${escapeHtml(result.code)}</span> ${escapeHtml(result.message)} ${
          stats ? `<span class="wp-paste-stats">${escapeHtml(stats)}</span>` : ''
        }`;
        return;
      }
      const list = addCustomFragment(result.record);
      setCustomFragments(list);
      this.renderRail();
      close();
      if (insert) this.insertFragment(result.fragment.id, this.page().root.id, undefined);
      const stats = result.sanitize;
      this.toast(
        `已存为片段：剥离脚本 ${stats.removedScripts} · 标签 ${stats.removedTags} · 按钮转换 ${stats.convertedButtons}`
      );
      this.render();
    };

    overlay.querySelector('#wp-paste-save')?.addEventListener('click', () => submit(false));
    overlay.querySelector('#wp-paste-insert')?.addEventListener('click', () => submit(true));
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') submit(true);
    });
  }

  // ---------- 页面与导航 ----------

  private renderPages(): void {
    const host = this.must<HTMLElement>('#wp-pages');
    const tabs = this.project.pages
      .map(
        (page) =>
          `<button class="wp-page-tab" type="button" role="tab" aria-selected="${page.id === this.page().id}" data-page="${page.id}">${escapeHtml(
            page.title || '未命名页面'
          )}<span class="wp-page-path">${escapeHtml(page.path)}</span></button>`
      )
      .join('');
    const add = this.project.pages.length < 3
      ? `<button class="wp-page-add" type="button" id="wp-add-page" title="新增页面（最多 3 个）">＋</button>`
      : '';
    host.innerHTML = tabs + add;

    for (const button of host.querySelectorAll<HTMLElement>('[data-page]')) {
      button.addEventListener('click', () => {
        this.selectedPageId = button.dataset.page!;
        this.selectedId = null;
        this.render();
      });
    }
    host.querySelector('#wp-add-page')?.addEventListener('click', () => this.addPage());
  }

  private addPage(): void {
    if (this.project.pages.length >= 3) return;
    const index = this.project.pages.length + 1;
    let path = `/page-${index}.html`;
    const used = new Set(this.project.pages.map((page) => page.path));
    let suffix = index;
    while (used.has(path)) {
      suffix += 1;
      path = `/page-${suffix}.html`;
    }
    const page: Page = {
      id: newPageId(),
      title: `页面 ${index}`,
      path,
      meta: {},
      root: createPageNode([])
    };
    this.commitSnapshot('pages', () => {
      this.project.pages.push(page);
    });
    this.selectedPageId = page.id;
    this.render();
  }

  private removePage(pageId: string): void {
    if (this.project.pages.length <= 1) return;
    this.commitSnapshot('pages', () => {
      this.project.pages = this.project.pages.filter((page) => page.id !== pageId);
    });
  }

  private updatePage(pageId: string, patch: Partial<Pick<Page, 'title' | 'path'>>): void {
    this.commitSnapshot('pages', () => {
      const page = this.project.pages.find((item) => item.id === pageId);
      if (!page) return;
      if (patch.title !== undefined) page.title = patch.title;
      if (patch.path !== undefined) page.path = patch.path.trim() === '' ? page.path : patch.path.trim();
    });
  }

  private navRow(item: NavItem, depth: number): string {
    const isGroup = item.href.trim() === '';
    return `<div class="wp-nav-row" data-nav="${item.id}">
      <div class="wp-nav-fields">
        <input class="wp-input" data-nav-label placeholder="标签" value="${escapeAttr(item.label)}">
        <input class="wp-input" data-nav-href placeholder="${depth === 0 ? '/ 或 https://…（留空=分组）' : '/page.html'}" value="${escapeAttr(item.href)}">
        <button class="wp-icon-btn" type="button" data-nav-del aria-label="删除导航项">×</button>
      </div>
      <div class="wp-nav-actions">
        ${depth === 0 ? `<button class="wp-btn wp-btn--ghost" type="button" data-nav-add-child>＋ 子项</button>` : ''}
        ${isGroup ? '<span class="wp-chip">分组</span>' : ''}
      </div>
      ${item.children.length ? `<div class="wp-nav-children">${item.children.map((child) => this.navRow(child, depth + 1)).join('')}</div>` : ''}
    </div>`;
  }

  private navEditorHtml(): string {
    const rows = this.project.nav.map((item) => this.navRow(item, 0)).join('');
    return `<details class="wp-section" ${this.project.nav.length ? '' : 'open'}><summary>站点导航 <span class="wp-chip">${
      countNav(this.project.nav)
    } 项</span></summary><div class="wp-section-body">
      <div id="wp-nav-list" class="wp-nav-list">${rows || '<span class="wp-empty-hint">还没有导航项，加一条试试。</span>'}</div>
      <button class="wp-btn" type="button" id="wp-nav-add">＋ 新增导航项</button>
      <span class="wp-empty-hint">导航是唯一真源：顶部导航、页脚、移动抽屉同时读它。</span>
    </div></details>`;
  }

  private bindNavEditor(): void {
    const list = this.inspector.querySelector('#wp-nav-list');
    if (!list) return;

    const findNav = (id: string): NavItem | null => {
      const visit = (items: NavItem[]): NavItem | null => {
        for (const item of items) {
          if (item.id === id) return item;
          const hit = visit(item.children);
          if (hit) return hit;
        }
        return null;
      };
      return visit(this.project.nav);
    };

    for (const row of list.querySelectorAll<HTMLElement>('[data-nav]')) {
      const id = row.dataset.nav!;
      const label = row.querySelector<HTMLInputElement>('[data-nav-label]');
      const href = row.querySelector<HTMLInputElement>('[data-nav-href]');
      label?.addEventListener('change', () => {
        if (!label.value.trim()) {
          this.toast('导航标签不能为空');
          label.value = findNav(id)?.label ?? '';
          return;
        }
        this.commitSnapshot('nav', () => {
          const item = findNav(id);
          if (item) item.label = label.value.trim();
        }, true);
      });
      href?.addEventListener('change', () => {
        this.commitSnapshot('nav', () => {
          const item = findNav(id);
          if (item) item.href = href.value.trim();
        }, true);
      });
      row.querySelector('[data-nav-del]')?.addEventListener('click', () => {
        this.commitSnapshot('nav', () => {
          const remove = (items: NavItem[]): NavItem[] =>
            items
              .filter((item) => item.id !== id)
              .map((item) => ({ ...item, children: remove(item.children) }));
          this.project.nav = remove(this.project.nav);
        });
      });
      row.querySelector('[data-nav-add-child]')?.addEventListener('click', () => {
        this.commitSnapshot('nav', () => {
          const item = findNav(id);
          if (!item) return;
          if (item.children.length >= 5) {
            this.toast('每组最多 5 个子项');
            return;
          }
          item.children.push({ id: newNavItemId(), label: '新子项', href: '/', children: [] });
        });
      });
    }

    this.inspector.querySelector('#wp-nav-add')?.addEventListener('click', () => {
      this.commitSnapshot('nav', () => {
        if (this.project.nav.length >= 8) {
          this.toast('导航项最多 8 条');
          return;
        }
        this.project.nav.push({ id: newNavItemId(), label: '新导航', href: '/', children: [] });
      });
    });
  }

  private pageSettingsHtml(): string {
    const page = this.page();
    return `<details class="wp-section" open><summary>页面设置</summary><div class="wp-section-body">
      <label class="wp-field"><span>页面标题</span>
        <input class="wp-input" id="wp-page-title" value="${escapeAttr(page.title)}"></label>
      <label class="wp-field"><span>站内路径</span>
        <input class="wp-input" id="wp-page-path" value="${escapeAttr(page.path)}" placeholder="/about.html"></label>
      <div class="wp-row">
        <span class="wp-chip">${this.project.pages.length}/3 页</span>
        ${
          this.project.pages.length > 1
            ? `<button class="wp-btn" type="button" id="wp-page-delete" style="color:#b91c1c">删除本页</button>`
            : ''
        }
      </div>
    </div></details>`;
  }

  private renderInspector(): void {
    const node = this.selectedId ? this.nodeOf(this.selectedId) : null;
    if (!node || node.kind !== 'element') {
      this.inspector.innerHTML = `
        <div class="wp-inspector-head">
          <h2 class="wp-inspector-title">检查器</h2>
          <p class="wp-inspector-sub">未选中节点</p>
        </div>
        ${this.pageSettingsHtml()}
        ${this.navEditorHtml()}
        <p class="wp-empty-hint">在画布上点选一个节点，或从左侧拖入片段。提示：按住 Alt 拖动画布节点可以调整顺序。</p>`;
      this.bindPageSettings();
      this.bindNavEditor();
      return;
    }

    const fragment = node.fragment ? getFragment(node.fragment.id) : null;
    const intent = node.intent ?? {};

    const paramsHtml = fragment
      ? fragment.params
          .map((spec) => {
            const value = node.props?.[spec.key];
            if (spec.type === 'boolean') {
              return `<label class="wp-field"><span>${spec.label}</span>
                <input type="checkbox" data-prop="${spec.key}" ${value ? 'checked' : ''}></label>`;
            }
            if (spec.type === 'richText') {
              return `<label class="wp-field"><span>${spec.label}</span>
                <textarea class="wp-textarea" data-prop="${spec.key}">${escapeHtml(String(value ?? ''))}</textarea></label>`;
            }
            if (spec.type === 'number') {
              return `<label class="wp-field"><span>${spec.label}</span>
                <input class="wp-input" type="number" data-prop="${spec.key}" min="${spec.min ?? 0}" max="${spec.max ?? 99}" value="${Number(value ?? 0)}"></label>`;
            }
            return `<label class="wp-field"><span>${spec.label}</span>
              <input class="wp-input" type="text" data-prop="${spec.key}" maxlength="${spec.maxLength ?? 120}" value="${escapeAttr(String(value ?? ''))}"></label>`;
          })
          .join('')
      : '';

    const slotHtml = fragment?.slots.length
      ? fragment.slots
          .map((spec) => {
            const used = (node.slots?.[spec.name] ?? []).length;
            return `<div class="wp-row"><span class="wp-chip ${used ? '' : 'wp-chip--warn'}">${spec.label} · ${used}/${spec.maxItems}</span></div>`;
          })
          .join('')
      : '';

    const spacingSelect = (key: keyof StyleIntent, label: string) => `
      <label class="wp-field"><span>${label}</span>
        <select class="wp-select" data-intent="${key}">
          <option value="">默认</option>
          ${SPACING_OPTIONS.map(
            (option) => `<option value="${option.value}" ${intent[key] === option.value ? 'selected' : ''}>${option.label}</option>`
          ).join('')}
        </select></label>`;

    const asset = node.assetId ? this.project.assets[node.assetId] : null;

    this.inspector.innerHTML = `
      <div class="wp-inspector-head">
        <h2 class="wp-inspector-title">${fragment ? fragment.name : node.tag}</h2>
        <p class="wp-inspector-sub">${fragment ? `片段 ${fragment.id}` : node.id}</p>
      </div>

      ${
        fragment
          ? `<details class="wp-section" open><summary>内容参数</summary><div class="wp-section-body">${paramsHtml || '<span class="wp-empty-hint">该片段无参数</span>'}${slotHtml}</div></details>`
          : ''
      }

      <details class="wp-section" open><summary>间距与排版</summary><div class="wp-section-body">
        ${spacingSelect('paddingY', '上下内边距')}
        ${spacingSelect('paddingX', '左右内边距')}
        ${spacingSelect('marginY', '上下外边距')}
        ${spacingSelect('gap', '子项间距')}
        ${spacingSelect('radius', '圆角')}
        <label class="wp-field"><span>文字对齐</span>
          <select class="wp-select" data-intent="textAlign">
            <option value="">默认</option>
            <option value="left" ${intent.textAlign === 'left' ? 'selected' : ''}>左</option>
            <option value="center" ${intent.textAlign === 'center' ? 'selected' : ''}>居中</option>
            <option value="right" ${intent.textAlign === 'right' ? 'selected' : ''}>右</option>
          </select></label>
      </div></details>

      <details class="wp-section"><summary>颜色</summary><div class="wp-section-body">
        <label class="wp-field"><span>文字颜色</span>
          <input class="wp-input" type="color" data-intent-color="textColor" value="${intent.textColor ?? '#134e4a'}"></label>
        <label class="wp-field"><span>背景颜色</span>
          <input class="wp-input" type="color" data-intent-color="background" value="${
            intent.background && intent.background.type === 'color' ? intent.background.value : '#ffffff'
          }"></label>
        <div class="wp-swatches">
          ${SWATCHES.map((color) => `<button class="wp-swatch" type="button" data-swatch="${color}" style="background:${color}" aria-label="使用 ${color}"></button>`).join('')}
        </div>
      </div></details>

      ${
        asset
          ? `<details class="wp-section" open><summary>图片</summary><div class="wp-section-body">
              <label class="wp-field"><span>替代文本（alt）</span>
                <input class="wp-input" id="wp-alt" value="${escapeAttr(asset.alt)}"></label>
              <div class="wp-row">
                <button class="wp-btn" type="button" id="wp-alt-ok">标记已确认</button>
                <button class="wp-btn" type="button" id="wp-alt-deco">装饰性</button>
              </div>
              <span class="wp-chip ${asset.altStatus === 'pending' ? 'wp-chip--error' : ''}">alt：${asset.altStatus}</span>
              <span class="wp-chip">${asset.width}×${asset.height} · ${Math.round(asset.bytes / 1024)}KB</span>
            </div></details>`
          : ''
      }

      <details class="wp-section"><summary>结构</summary><div class="wp-section-body">
        <div class="wp-row">
          <button class="wp-btn" type="button" data-action="up">上移</button>
          <button class="wp-btn" type="button" data-action="down">下移</button>
        </div>
        <div class="wp-row">
          <button class="wp-btn" type="button" data-action="image">插入图片</button>
          <button class="wp-btn" type="button" data-action="delete" style="color:#b91c1c">删除节点</button>
        </div>
      </div></details>
      ${this.navEditorHtml()}`;

    this.bindInspector(node, fragment);
    this.bindNavEditor();
  }

  private bindPageSettings(): void {
    const title = this.inspector.querySelector<HTMLInputElement>('#wp-page-title');
    const path = this.inspector.querySelector<HTMLInputElement>('#wp-page-path');
    const pageId = this.page().id;
    title?.addEventListener('change', () => {
      this.updatePage(pageId, { title: title.value.trim() || '未命名页面' });
    });
    path?.addEventListener('change', () => {
      const value = path.value.trim();
      const normalized = value === '' ? pageId && this.page().path : value.startsWith('/') ? value : `/${value}`;
      this.updatePage(pageId, { path: normalized });
    });
    this.inspector.querySelector('#wp-page-delete')?.addEventListener('click', () => this.removePage(pageId));
  }

  private bindInspector(node: ElementNode, fragment: ReturnType<typeof getFragment>): void {
    for (const input of this.inspector.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-prop]')) {
      const key = input.dataset.prop!;
      const spec = fragment?.params.find((param) => param.key === key);
      const readValue = (): PropValue => {
        if (spec?.type === 'number') return Number(input.value);
        if (spec?.type === 'boolean') return (input as HTMLInputElement).checked;
        if (spec?.type === 'richText') return { html: input.value };
        return input.value;
      };
      // 键入即预览：直接改当前节点并重绘画布，不逐键入撤销栈
      input.addEventListener('input', () => {
        const live = this.nodeOf(node.id);
        if (!live || live.kind !== 'element') return;
        live.props = { ...(live.props ?? {}), [key]: readValue() };
        this.renderCanvas();
        this.persist();
      });
      input.addEventListener('change', () => {
        const value = readValue();
        this.updateNode(node.id, (clone) => {
          clone.props = { ...(clone.props ?? {}), [key]: value };
        });
      });
    }

    for (const select of this.inspector.querySelectorAll<HTMLSelectElement>('[data-intent]')) {
      select.addEventListener('change', () => {
        const key = select.dataset.intent as keyof StyleIntent;
        const value = select.value as SpacingToken;
        this.updateNode(node.id, (clone) => {
          const intent = { ...(clone.intent ?? {}) } as Record<string, unknown>;
          if (value) intent[key] = value;
          else delete intent[key];
          clone.intent = intent as StyleIntent;
        });
      });
    }

    for (const input of this.inspector.querySelectorAll<HTMLInputElement>('[data-intent-color]')) {
      input.addEventListener('change', () => {
        const key = input.dataset.intentColor;
        this.updateNode(node.id, (clone) => {
          const intent = { ...(clone.intent ?? {}) };
          if (key === 'background') intent.background = { type: 'color', value: input.value };
          else intent.textColor = input.value;
          clone.intent = intent;
        });
      });
    }

    for (const swatch of this.inspector.querySelectorAll<HTMLElement>('[data-swatch]')) {
      swatch.addEventListener('click', () => {
        this.updateNode(node.id, (clone) => {
          clone.intent = { ...(clone.intent ?? {}), textColor: swatch.dataset.swatch! };
        });
      });
    }

    this.inspector.querySelector('[data-action="up"]')?.addEventListener('click', () => this.nudge(node.id, -1));
    this.inspector.querySelector('[data-action="down"]')?.addEventListener('click', () => this.nudge(node.id, 1));
    this.inspector.querySelector('[data-action="delete"]')?.addEventListener('click', () => this.removeNode(node.id));
    this.inspector.querySelector('[data-action="image"]')?.addEventListener('click', () => {
      this.must<HTMLInputElement>('#wp-file-image').click();
    });

    const altInput = this.inspector.querySelector<HTMLInputElement>('#wp-alt');
    if (node.assetId && altInput) {
      altInput.addEventListener('change', () => {
        const asset = this.project.assets[node.assetId!];
        asset.alt = altInput.value;
        this.persist();
      });
      this.inspector.querySelector('#wp-alt-ok')?.addEventListener('click', () => {
        const asset = this.project.assets[node.assetId!];
        asset.alt = altInput.value;
        asset.altStatus = 'confirmed';
        this.persist();
        this.render();
      });
      this.inspector.querySelector('#wp-alt-deco')?.addEventListener('click', () => {
        const asset = this.project.assets[node.assetId!];
        asset.alt = '';
        asset.altStatus = 'decorative';
        this.persist();
        this.render();
      });
    }
  }

  private nudge(nodeId: string, delta: number): void {
    const location = this.locationOf(nodeId);
    const list = this.siblingsOf(nodeId);
    if (!location || !list) return;
    const next = location.index + delta;
    if (next < 0 || next >= list.length) return;
    const parentPath = this.pathOf(location.parentId);
    if (!parentPath) return;
    this.commit('调整顺序', [
      {
        op: 'move',
        path: parentPath,
        slot: location.slot,
        fromSlot: location.slot,
        before: { parentId: location.parentId, index: location.index },
        after: { parentId: location.parentId, index: next }
      }
    ]);
  }

  private parentOf(nodeId: string): ElementNode | null {
    const visit = (node: Node): ElementNode | null => {
      if (node.kind === 'text') return null;
      if ((node.children ?? []).some((child) => child.id === nodeId)) return node;
      for (const child of node.children ?? []) {
        const hit = visit(child);
        if (hit) return hit;
      }
      for (const list of Object.values(node.slots ?? {})) {
        if (list.some((child) => child.id === nodeId)) return node;
        for (const child of list) {
          const hit = visit(child);
          if (hit) return hit;
        }
      }
      return null;
    };
    return visit(this.page().root);
  }

  private siblingsOf(nodeId: string): Node[] | null {
    const parent = this.parentOf(nodeId);
    if (!parent) return null;
    if ((parent.children ?? []).some((child) => child.id === nodeId)) return parent.children;
    for (const list of Object.values(parent.slots ?? {})) {
      if (list.some((child) => child.id === nodeId)) return list;
    }
    return null;
  }

  // ---------- 导出 ----------

  private buildExport(geometryDrift?: { nodeId: string; viewport: number; deltaPx: number }[]) {
    const utilitiesCss = this.runtime.snapshot();
    const usedFragments = new Set<string>();
    const visit = (node: Node) => {
      if (node.kind === 'text') return;
      if (node.fragment) usedFragments.add(node.fragment.id);
      for (const child of node.children ?? []) visit(child);
      for (const list of Object.values(node.slots ?? {})) for (const child of list) visit(child);
    };
    for (const page of this.project.pages) visit(page.root);

    const fragmentScripts: Record<string, string> = {};
    for (const id of usedFragments) {
      const fragment = getFragment(id);
      if (fragment?.scriptJs) fragmentScripts[id] = fragment.scriptJs;
    }

    return exportProject(this.project, fragmentIds(), {
      utilitiesCss,
      baseCss,
      fragmentsCss: fragmentsCss(),
      fragmentScripts,
      motionJs: '',
      geometryDrift,
      blobOfAsset: (asset) => this.assetBytes.get(asset.id) ?? null
    });
  }

  private async exportSite(): Promise<void> {
    this.toast('校验几何一致性…');
    const fingerprint = await collectFingerprint({
      project: this.project,
      canvas: this.canvas,
      baseCss,
      utilitiesCss: this.runtime.snapshot(),
      fragmentsCss: fragmentsCss()
    });
    const drift = fingerprint.entries
      .filter((entry) => entry.status === 'drift')
      .map((entry) => ({ nodeId: entry.nodeId, viewport: entry.viewport, deltaPx: entry.deltaPx }));

    const exported = this.buildExport(drift);
    const blockers = exported.report.validations.filter((item) => item.severity === 'Blocker');
    if (exported.blocked) {
      this.drawer(
        '导出被阻断',
        blockers.map((item) => ({ title: item.code, body: item.message, tone: 'error' }))
      );
      return;
    }
    const warnings = exported.report.validations.filter((item) => item.severity !== 'Blocker');
    if (warnings.length) {
      this.drawer(
        '导出完成（含提醒）',
        warnings.map((item) => ({ title: item.code, body: item.message, tone: 'warn' }))
      );
    }
    const bytes = zipExport(exported);
    downloadBlob(new Blob([toArrayBuffer(bytes)], { type: 'application/zip' }), 'site.zip');
    this.toast(`已导出 site.zip · ${exported.files.length} 个文件`);
  }

  private async runFingerprint(): Promise<void> {
    this.toast('测量中…');
    const result = await collectFingerprint({
      project: this.project,
      canvas: this.canvas,
      baseCss,
      utilitiesCss: this.runtime.snapshot(),
      fragmentsCss: fragmentsCss()
    });
    const entries = result.entries;
    if (!entries.length) {
      this.drawer('几何指纹', [{ title: '跳过', body: result.skipped ?? '当前环境无法测量', tone: 'warn' }]);
      return;
    }
    const match = entries.filter((entry) => entry.status === 'match').length;
    const near = entries.filter((entry) => entry.status === 'near').length;
    const drift = entries.filter((entry) => entry.status === 'drift').length;
    const ratio = Math.round((match / entries.length) * 100);
    this.drawer('几何指纹', [
      {
        title: `≤1px 占比 ${ratio}%`,
        body: `匹配 ${match} · 轻微 ${near} · 漂移 ${drift}（共 ${entries.length} 个测量点）`,
        tone: ratio >= 95 ? undefined : 'warn'
      },
      ...entries
        .filter((entry) => entry.status === 'drift')
        .slice(0, 6)
        .map((entry) => ({ title: `${entry.nodeId} @${entry.viewport}`, body: `偏差 ${entry.deltaPx.toFixed(1)}px`, tone: 'error' as const }))
    ]);
  }

  // ---------- 提示 ----------

  private setStatus(text: string, tone?: 'dirty' | 'error'): void {
    this.statusEl.textContent = text;
    if (tone) this.statusEl.dataset.tone = tone;
    else delete this.statusEl.dataset.tone;
  }

  private toast(text: string): void {
    const el = document.createElement('div');
    el.className = 'wp-toast';
    el.textContent = text;
    document.body.append(el);
    window.setTimeout(() => el.remove(), 2400);
  }

  private drawer(title: string, items: { title: string; body: string; tone?: 'warn' | 'error' }[]): void {
    document.querySelector('.wp-drawer')?.remove();
    const el = document.createElement('section');
    el.className = 'wp-drawer';
    el.innerHTML = `<header><span>${escapeHtml(title)}</span><button class="wp-icon-btn" type="button" aria-label="关闭">×</button></header>
      <ul>${items
        .map(
          (item) =>
            `<li><code>${escapeHtml(item.title)}</code><span style="${item.tone === 'error' ? 'color:#b91c1c' : item.tone === 'warn' ? 'color:#92400e' : ''}">${escapeHtml(item.body)}</span></li>`
        )
        .join('')}</ul>`;
    el.querySelector('button')?.addEventListener('click', () => el.remove());
    document.body.append(el);
  }
}

// ---------- 工具 ----------

const ICON = {
  undo: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/></svg>`,
  redo: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/></svg>`,
  upload: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>`,
  download: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg>`,
  target: `<svg class="wp-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,
  package: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>`,
  paste: `<svg class="wp-icon" viewBox="0 0 24 24"><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M9 4h6v3H9z"/><path d="M10 12h4M10 16h4"/></svg>`
};

function iconOf(group: string): string {
  const paths: Record<string, string> = {
    nav: '<path d="M4 6h16M4 12h10M4 18h7"/>',
    content: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="9" height="6" rx="1.5"/>',
    media: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m7 15 3-3 3 3 2-2 2 2"/>',
    布局: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18M12 12v8"/>',
    文字: '<path d="M4 6h16M9 6v12M15 12h5M15 18h5"/>',
    按钮: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M9 12h6"/>',
    链接: '<path d="M9 15l6-6"/><path d="M8 12 6 14a3 3 0 0 0 4 4l2-2"/><path d="M16 12l2-2a3 3 0 0 0-4-4l-2 2"/>',
    图片: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m5 17 4-4 3 3 2-2 4 4"/>',
    视频: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    表单: '<rect x="3" y="6" width="18" height="5" rx="1.5"/><rect x="3" y="14" width="18" height="5" rx="1.5"/>'
  };
  return `<svg class="wp-icon" viewBox="0 0 24 24">${paths[group] ?? paths.content}</svg>`;
}

function injectBaseCss(doc: Document): void {
  if (doc.head.querySelector('style[data-wp-base]')) return;
  const style = doc.createElement('style');
  style.setAttribute('data-wp-base', '');
  style.textContent = baseCss;
  doc.head.prepend(style);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value);
}

function cssEscape(value: string): string {
  return value.replace(/([^\w-])/g, '\\$1');
}

function countNodes(node: Node): number {
  if (node.kind === 'text') return 1;
  let total = 1;
  for (const child of node.children ?? []) total += countNodes(child);
  for (const list of Object.values(node.slots ?? {})) for (const child of list) total += countNodes(child);
  return total;
}

function countNav(items: NavItem[]): number {
  return items.reduce((sum, item) => sum + 1 + countNav(item.children), 0);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 供 main.ts 使用：把已有工程与容器拼起来 */
export function mountEditor(root: HTMLElement, project: Project = createEmptyProject()): EditorApp {
  return new EditorApp(root, project);
}

export { newNodeId, resolvePath, validate };
