/**
 * `Project` ↔ 协作内核的映射。
 *
 * 内核（`doc.ts`）只认识「节点 + 字段 + 位置」，这里负责三件事：
 *
 * 1. **拍平**：节点的 `attrs` / `props` / `inlineStyle` 三个字典按 `前缀.键` 拍成独立字段，
 *    这样 A 改 `attrs.class`、B 改 `props.title` 能各归各的 LWW 寄存器，不会互相覆盖；
 * 2. **结构**：`children` 与 `slots` 不进字段，而是靠子节点自己的 `place` 表达
 *    （父的 `slots` 字段只记「插槽名有哪些」）；页面挂在 `ROOT / pages` 上，页根挂在 `<pageId> / root` 上；
 * 3. **还原**：按 `(ord, id)` 收集子节点重建树。墓碑节点连同整棵子树一起消失。
 *
 * 约定：这里是**纯函数 + 一次性种子**，不做增量 diff。增量由上层把 `Patch` 翻成 op 后调 `CollabDoc`。
 */
import type { ElementNode, Node, Page, PageNode, Project } from '../model/types';
import { CollabDoc, ROOT, type NodeView } from './doc';
import { ordBetween } from './order';

/** 文档级标量（除 `pages` 之外的全部 Project 字段），键名前缀 `project.` */
const PROJECT_FIELDS = [
  'schemaVersion',
  'id',
  'name',
  'site',
  'updatedAt',
  'nav',
  'assets',
  'theme',
  'globalStyles',
  'sanitize',
  'externalSkips',
  'pasteWarnings',
  'customDevices',
  'libraryOpen',
  'plugins'
] as const;

const SLOT_PREFIX = 'slot:';

/** 节点 → 字段字典（结构性的 children / slots 不走这里） */
export function fieldsOfNode(node: Node): Record<string, unknown> {
  const source = node as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'id' || key === 'children' || key === 'slots') continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  if (node.kind === 'element') {
    if (node.children === null) out.childrenNull = true;
    if (node.slots) out.slots = Object.keys(node.slots);
    for (const [key, value] of Object.entries(node.attrs ?? {})) out[`attrs.${key}`] = value;
    for (const [key, value] of Object.entries(node.props ?? {})) out[`props.${key}`] = value;
    for (const [key, value] of Object.entries(node.inlineStyle ?? {})) {
      out[`inlineStyle.${key}`] = value;
    }
  }
  return out;
}

/** 把一个节点的整棵子树写进内核（种子用） */
function seedSubtree(doc: CollabDoc, node: Node, parent: string, slot: string, ord: string): void {
  doc.putNode(node.id, { place: { parent, slot, ord }, fields: fieldsOfNode(node) });
  if (node.kind === 'text') return;

  if (node.children) {
    let previous: string | null = null;
    for (const child of node.children) {
      previous = ordBetween(previous, null);
      seedSubtree(doc, child, node.id, 'children', previous);
    }
  }
  for (const [slotName, list] of Object.entries(node.slots ?? {})) {
    let previous: string | null = null;
    for (const child of list) {
      previous = ordBetween(previous, null);
      seedSubtree(doc, child, node.id, `${SLOT_PREFIX}${slotName}`, previous);
    }
  }
}

/** 用一份 `Project` 给内核建初始状态（新端接入 / 从本地已有的工程开协作时） */
export function seedDocFromProject(doc: CollabDoc, project: Project): void {
  for (const key of PROJECT_FIELDS) {
    const value = (project as unknown as Record<string, unknown>)[key];
    if (value !== undefined) doc.putMeta(`project.${key}`, value);
  }

  let pageOrd: string | null = null;
  for (const page of project.pages) {
    pageOrd = ordBetween(pageOrd, null);
    doc.putNode(page.id, {
      place: { parent: ROOT, slot: 'pages', ord: pageOrd },
      fields: {
        'page.title': page.title,
        'page.path': page.path,
        'page.meta': page.meta ?? {},
        ...(page.styles ? { 'page.styles': page.styles } : {})
      }
    });
    seedSubtree(doc, page.root, page.id, 'root', 'V');
  }
}

function takePrefixed(fields: Record<string, unknown>, prefix: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const head = `${prefix}.`;
  for (const [key, value] of Object.entries(fields)) {
    if (key.startsWith(head)) out[key.slice(head.length)] = value;
  }
  return out;
}

/** 按 id 重建一棵子树；墓碑（alive=false）已被 `childrenOf` 过滤 */
interface ProjectionContext {
  /** null = 全量重建（不共享对象）；否则只有落在这个集合里的节点才会重建 */
  stale: Set<string> | null;
  /** id → 上次建出来的节点（`null` 表示墓碑/建不出来） */
  cache: Map<string, Node | null>;
  stats: { rebuilt: number; reused: number };
}

function buildNode(doc: CollabDoc, id: string, ctx?: ProjectionContext): Node | null {
  if (ctx && ctx.stale && !ctx.stale.has(id)) {
    const cached = ctx.cache.get(id);
    if (cached !== undefined) {
      ctx.stats.reused += 1;
      return cached;
    }
  }
  const built = buildNodeFresh(doc, id, ctx);
  if (ctx) {
    ctx.cache.set(id, built);
    ctx.stats.rebuilt += 1;
  }
  return built;
}

function buildNodeFresh(doc: CollabDoc, id: string, ctx?: ProjectionContext): Node | null {
  const fields = doc.fieldsOf(id);
  if (fields.kind === 'text') {
    // 有字符寄存器就以它为准（字符级合并后的真实内容），否则回落到字段里那一次写入
    return { kind: 'text', id, text: doc.textOf(id) ?? String(fields.text ?? '') };
  }
  if (!doc.has(id)) return null;

  const node = {
    kind: 'element',
    id,
    tag: String(fields.tag ?? 'div'),
    attrs: takePrefixed(fields, 'attrs') as Record<string, string>,
    classList: Array.isArray(fields.classList) ? (fields.classList as string[]) : [],
    fragment: (fields.fragment as ElementNode['fragment']) ?? null,
    children: fields.childrenNull === true ? null : ([] as Node[])
  } as ElementNode;

  const optional = [
    'anim',
    'assetId',
    'sourceFragmentId',
    'componentType',
    'rawHtml',
    'parseStatus',
    'intent',
    'hidden',
    'name',
    'locked',
    'visible',
    'deinteracted'
  ] as const;
  for (const key of optional) {
    if (fields[key] !== undefined) (node as unknown as Record<string, unknown>)[key] = fields[key];
  }
  const props = takePrefixed(fields, 'props');
  if (Object.keys(props).length > 0) node.props = props as ElementNode['props'];
  const inlineStyle = takePrefixed(fields, 'inlineStyle');
  if (Object.keys(inlineStyle).length > 0) node.inlineStyle = inlineStyle as Record<string, string>;

  if (node.children) {
    for (const child of doc.childrenOf(id, 'children')) {
      const built = buildNode(doc, child.id, ctx);
      if (built) node.children.push(built);
    }
  }
  const slotNames = Array.isArray(fields.slots) ? (fields.slots as string[]) : [];
  if (slotNames.length > 0) {
    node.slots = {};
    for (const name of slotNames) {
      const list: Node[] = [];
      for (const child of doc.childrenOf(id, `${SLOT_PREFIX}${name}`)) {
        const built = buildNode(doc, child.id, ctx);
        if (built) list.push(built);
      }
      node.slots[name] = list;
    }
  }
  return node;
}

function buildPage(doc: CollabDoc, view: NodeView, ctx?: ProjectionContext): Page | null {
  const rootView = doc.childrenOf(view.id, 'root')[0];
  if (!rootView) return null;
  const root = buildNode(doc, rootView.id, ctx);
  if (!root || root.kind === 'text') return null;
  const fields = view.fields;
  const page: Page = {
    id: view.id,
    title: String(fields['page.title'] ?? ''),
    path: String(fields['page.path'] ?? '/'),
    meta: (fields['page.meta'] ?? {}) as Page['meta'],
    root: root as PageNode
  };
  if (fields['page.styles']) page.styles = fields['page.styles'] as Page['styles'];
  return page;
}

/** 内核 → `Project`。结果里不含 `undefined` 字段，可直接 JSON 化 */
export function projectFromDoc(doc: CollabDoc): Project {
  const pages: Page[] = [];
  for (const view of doc.childrenOf(ROOT, 'pages')) {
    const page = buildPage(doc, view);
    if (page) pages.push(page);
  }
  return assemble(doc, pages);
}

/** 把文档级字段 + 页面列表拼成 `Project`（两份入口共用，保证形状一致） */
function assemble(doc: CollabDoc, pages: Page[]): Project {
  const meta = doc.metaAll();
  const project = {
    schemaVersion: (meta['project.schemaVersion'] as number | undefined) ?? 1,
    id: (meta['project.id'] as string | undefined) ?? 'proj',
    name: (meta['project.name'] as string | undefined) ?? '未命名站点',
    updatedAt: (meta['project.updatedAt'] as string | undefined) ?? new Date(0).toISOString(),
    pages,
    nav: (meta['project.nav'] as Project['nav'] | undefined) ?? [],
    assets: (meta['project.assets'] as Project['assets'] | undefined) ?? {}
  } as Project;

  const optional = [
    'site',
    'theme',
    'globalStyles',
    'sanitize',
    'externalSkips',
    'pasteWarnings',
    'customDevices',
    'libraryOpen',
    'plugins'
  ] as const;
  for (const key of optional) {
    const value = meta[`project.${key}`];
    if (value !== undefined) (project as unknown as Record<string, unknown>)[key] = value;
  }
  return project;
}

export interface ProjectorOptions {
  /**
   * 未变动的子树是否复用上一次的对象引用（默认 `true`）。
   *
   * 打开时投影代价只与「变了几层、几个兄弟」有关，与文档总节点数无关；
   * 代价是返回的树**是只读视图**：共享的子树同时存在于上一版 `Project` 里，
   * 谁就地改它就会把上一版也改脏（编辑器内部会就地改节点，所以它走 `projectFromDoc`）。
   */
  share?: boolean;
}

/**
 * 增量投影器：只重建「变更路径」，其余子树直接复用。
 *
 * 解决的问题：`projectFromDoc` 每次都从头走全树，几十万节点的工程合并一次就重建一次，
 * 而实际一次远端合往往只动了一个段落的一个字段。
 *
 * 脏集合从 `CollabDoc.subscribe` 来：变更的节点 id + 位置变化时的旧父 id，
 * 二者各自沿 `place` 链向上标脏，于是「一条路径 + 它的兄弟数组」就是重建范围。
 */
export class ProjectProjector {
  private readonly doc: CollabDoc;
  private readonly share: boolean;
  private readonly unsubscribe: () => void;
  private readonly nodeCache = new Map<string, Node | null>();
  private readonly pageCache = new Map<string, Page>();
  private dirty = new Set<string>();
  private dirtyMeta = true;
  /** 上一次投影的重建/复用计数，诊断与测试用 */
  readonly stats = { rebuilt: 0, reused: 0, pages: 0 };

  constructor(doc: CollabDoc, options: ProjectorOptions = {}) {
    this.doc = doc;
    this.share = options.share !== false;
    this.unsubscribe = doc.subscribe((change) => {
      for (const id of change.ids) this.dirty.add(id);
      for (const id of change.formerParents) this.dirty.add(id);
      if (change.meta) this.dirtyMeta = true;
    });
  }

  /** 文档级字段变了就必须重读；页面/节点的字段变化由订阅自动标脏 */
  get pending(): boolean {
    return this.dirtyMeta || this.dirty.size > 0;
  }

  dispose(): void {
    this.unsubscribe();
    this.nodeCache.clear();
    this.pageCache.clear();
  }

  /** 手动标脏（`share: false` 之外，只有「改完再投影」这种自管流程用得上） */
  invalidate(ids?: Iterable<string>): void {
    if (!ids) {
      this.nodeCache.clear();
      this.pageCache.clear();
      this.dirtyMeta = true;
      this.dirty.clear();
      return;
    }
    for (const id of ids) this.dirty.add(id);
  }

  project(): Project {
    this.stats.rebuilt = 0;
    this.stats.reused = 0;

    if (!this.share) {
      // 不共享：退回全量重建（对象绝不会与上一版重叠）
      this.dirty.clear();
      this.dirtyMeta = false;
      const pages: Page[] = [];
      for (const view of this.doc.childrenOf(ROOT, 'pages')) {
        const page = buildPage(this.doc, view);
        if (page) pages.push(page);
      }
      this.stats.pages = pages.length;
      return assemble(this.doc, pages);
    }

    const stale = this.collectStale();
    const ctx: ProjectionContext = { stale, cache: this.nodeCache, stats: this.stats };
    const pages: Page[] = [];
    for (const view of this.doc.childrenOf(ROOT, 'pages')) {
      const cached = this.pageCache.get(view.id);
      if (!stale.has(view.id) && cached) {
        pages.push(cached);
        continue;
      }
      const page = buildPage(this.doc, view, ctx);
      if (!page) continue;
      this.pageCache.set(view.id, page);
      pages.push(page);
    }

    // 页面被删掉的，缓存里也要清掉，否则下次同 id 复活会拿到旧对象
    const alive = new Set(pages.map((page) => page.id));
    for (const id of [...this.pageCache.keys()]) if (!alive.has(id)) this.pageCache.delete(id);

    this.dirty.clear();
    this.dirtyMeta = false;
    this.stats.pages = pages.length;
    return assemble(this.doc, pages);
  }

  /** 脏节点 + 它们的全部祖先；换父时旧父已在 `formerParents` 里，同样沿链上标 */
  private collectStale(): Set<string> {
    const stale = new Set<string>();
    for (const id of this.dirty) {
      let current: string | null = id;
      let guard = 0;
      while (current && !stale.has(current) && guard < 4096) {
        stale.add(current);
        current = this.doc.placeOf(current)?.parent ?? null;
        guard += 1;
      }
    }
    return stale;
  }
}