/**
 * 编辑器外壳（单文档架构，§4）：画布在 `#wp-canvas`，UI 挂 `#wp-ui` 的 Shadow DOM。
 * Phase A 只做：装载 / 选中 / 文本与意图编辑 / 撤销 / 导出。
 */
import type { ElementNode, Node, Project, StyleIntent } from './model/types';
import { createElementNode, createEmptyProject, createTextNode, findNode } from './model/project';
import { applyCommand, type Command, type Patch } from './commands/patch';
import { renderNode, buildOverrideCss, type RenderContext } from './render/renderNode';
import { exportProject, zipExport } from './export/exportProject';
import { BUILTIN_FRAGMENTS, fragmentIds } from './fragments/registry';
import { baseCss } from './styles/base';

export interface EditorState {
  project: Project;
  selectedId: string | null;
  undoStack: Command[];
  redoStack: Command[];
}

export class Editor {
  readonly state: EditorState;
  private readonly canvas: HTMLElement;
  private readonly ui: ShadowRoot;

  constructor(host: HTMLElement, project: Project = createEmptyProject()) {
    this.state = { project, selectedId: null, undoStack: [], redoStack: [] };

    this.canvas = document.createElement('div');
    this.canvas.id = 'wp-canvas';
    this.canvas.className = 'wp-canvas';
    host.append(this.canvas);

    const uiHost = document.createElement('div');
    uiHost.id = 'wp-ui';
    host.append(uiHost);
    this.ui = uiHost.attachShadow({ mode: 'open' });

    this.canvas.addEventListener('click', (event) => this.onCanvasClick(event));
    this.render();
  }

  private get page() {
    return this.state.project.pages[0];
  }

  private render(): void {
    const overrides = new Map<string, string[]>();
    const ctx: RenderContext = {
      mode: 'editor',
      nav: this.state.project.nav,
      assets: this.state.project.assets,
      overrides
    };
    this.canvas.innerHTML = renderNode(this.page.root, ctx);
    if (this.state.selectedId) {
      const el = this.canvas.querySelector<HTMLElement>(`[data-wp-id="${this.state.selectedId}"]`);
      el?.classList.add('wp-selected');
    }
    this.renderUi();
  }

  private onCanvasClick(event: MouseEvent): void {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-wp-id]');
    this.state.selectedId = target?.dataset.wpId ?? null;
    this.render();
  }

  private commit(patches: Patch[], label: string): void {
    const command: Command = { id: `c_${Date.now()}`, label, patches };
    const { project, inverse } = applyCommand(this.state.project, command, this.page.id);
    this.state.project = project;
    this.state.undoStack.push(inverse);
    this.state.redoStack = [];
    this.render();
  }

  undo(): void {
    const inverse = this.state.undoStack.pop();
    if (!inverse) return;
    this.state.project = applyCommand(this.state.project, inverse, this.page.id).project;
    this.render();
  }

  private setText(node: ElementNode, text: string): void {
    const path = this.pathTo(node.id);
    if (!path) return;
    const patch: Patch = {
      op: 'replace',
      path,
      before: structuredClone(node),
      after: { ...structuredClone(node), children: [createTextNode(text)] }
    };
    this.commit([patch], '改文本');
  }

  private setIntent(node: ElementNode, intent: StyleIntent): void {
    const path = this.pathTo(node.id);
    if (!path) return;
    const patch: Patch = {
      op: 'replace',
      path,
      before: structuredClone(node),
      after: { ...structuredClone(node), intent: { ...node.intent, ...intent } }
    };
    this.commit([patch], '改样式');
  }

  private pathTo(id: string): string[] | null {
    const walk = (node: Node, trail: string[]): string[] | null => {
      const next = [...trail, node.id];
      if (node.id === id) return next;
      if (node.kind === 'text' || !node.children) return null;
      for (const child of node.children) {
        const hit = walk(child, next);
        if (hit) return hit;
      }
      return null;
    };
    return walk(this.page.root, []);
  }

  insertFragment(fragmentId: string): void {
    const fragment = BUILTIN_FRAGMENTS.find((item) => item.id === fragmentId);
    if (!fragment) return;
    const node = createElementNode('div', {
      classList: [fragment.scopeClass],
      fragment: { id: fragment.id },
      children: [createTextNode(fragment.name)]
    });
    const root = this.page.root;
    this.commit(
      [{ op: 'insert', path: [root.id], index: root.children?.length ?? 0, after: node }],
      `插入${fragment.name}`
    );
  }

  exportZip(): Blob {
    const exported = exportProject(this.state.project, fragmentIds(), {
      baseCss,
      utilitiesCss: '',
      fragmentsCss: BUILTIN_FRAGMENTS.map((f) => `.${f.scopeClass} { display: block; }`).join('\n'),
      motionJs: 'document.documentElement.classList.add("wp-motion");'
    });
    const bytes = zipExport(exported);
    this.lastReport = exported.report;
    const buffer = new ArrayBuffer(bytes.length);
    new Uint8Array(buffer).set(bytes);
    return new Blob([buffer], { type: 'application/zip' });
  }

  lastReport: ReturnType<typeof exportProject>['report'] | null = null;

  private renderUi(): void {
    const fragments = BUILTIN_FRAGMENTS.map(
      (fragment) => `<button data-frag="${fragment.id}">${fragment.name}</button>`
    ).join('');
    const selected = this.state.selectedId ? findNode(this.page.root, this.state.selectedId) : null;
    const textValue =
      selected && selected.kind === 'element' && selected.children?.length === 1 && selected.children[0].kind === 'text'
        ? selected.children[0].text
        : '';

    this.ui.innerHTML = `
      <style>
        :host { all: initial; }
        .bar { position: fixed; right: 16px; top: 16px; width: 260px; font: 13px/1.6 system-ui, sans-serif;
               background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px; z-index: 10; }
        h3 { margin: 0 0 8px; font-size: 13px; color: #111827; }
        .row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
        button { font: inherit; padding: 4px 8px; border: 1px solid #d1d5db; border-radius: 6px; background: #f9fafb; cursor: pointer; }
        input, select { font: inherit; width: 100%; padding: 4px 6px; border: 1px solid #d1d5db; border-radius: 6px; }
        label { display: block; margin: 6px 0 2px; color: #374151; }
      </style>
      <div class="bar">
        <h3>片段库</h3>
        <div class="row">${fragments}</div>
        <h3>属性</h3>
        <label>文本</label>
        <input id="text" value="${textValue.replace(/"/g, '&quot;')}" ${selected ? '' : 'disabled'} />
        <label>文本色</label>
        <input id="color" placeholder="#111827" />
        <label>圆角</label>
        <select id="radius">
          <option value="">不改</option>
          <option value="none">none</option>
          <option value="sm">sm</option>
          <option value="md">md</option>
          <option value="lg">lg</option>
        </select>
        <div class="row" style="margin-top:10px">
          <button id="undo">撤销</button>
          <button id="export">导出 zip</button>
        </div>
      </div>
    `;

    this.ui.querySelectorAll<HTMLButtonElement>('[data-frag]').forEach((button) => {
      button.addEventListener('click', () => this.insertFragment(button.dataset.frag!));
    });
    this.ui.querySelector<HTMLButtonElement>('#undo')?.addEventListener('click', () => this.undo());
    this.ui.querySelector<HTMLButtonElement>('#export')?.addEventListener('click', () => {
      const blob = this.exportZip();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'site.zip';
      anchor.click();
      URL.revokeObjectURL(url);
    });
    this.ui.querySelector<HTMLInputElement>('#text')?.addEventListener('change', (event) => {
      const node = this.state.selectedId ? findNode(this.page.root, this.state.selectedId) : null;
      if (node?.kind === 'element') this.setText(node, (event.target as HTMLInputElement).value);
    });
    this.ui.querySelector<HTMLInputElement>('#color')?.addEventListener('change', (event) => {
      const node = this.state.selectedId ? findNode(this.page.root, this.state.selectedId) : null;
      if (node?.kind === 'element') this.setIntent(node, { textColor: (event.target as HTMLInputElement).value });
    });
    this.ui.querySelector<HTMLSelectElement>('#radius')?.addEventListener('change', (event) => {
      const node = this.state.selectedId ? findNode(this.page.root, this.state.selectedId) : null;
      const value = (event.target as HTMLSelectElement).value;
      if (node?.kind === 'element' && value) {
        this.setIntent(node, { radius: value as StyleIntent['radius'] });
      }
    });
  }
}

export { buildOverrideCss };
