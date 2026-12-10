import { describe, expect, it } from 'vitest';

/**
 * 架构约束的可执行版本。
 *
 * 这些规则以前只写在 `docs/` 里，靠人自觉；现在由测试守住：
 * 谁把依赖方向改反了、谁把单文件又堆胖了，`npm test` 直接红。
 *
 * 口径：
 * - 只统计**运行时**导入。纯 `import type` 编译期擦除，不构成模块依赖。
 * - 「层」= `src/editor/` 下的一级目录；`editor/app.ts` 单独算 `APP` 层。
 * - 源码用 Vite 的 `?raw` 读进来，不引 Node 内建模块（tsconfig 只带 vite/client 类型）。
 */

/** `{ 'editor/app.ts': 源码 }`，键是相对 `src/` 的路径 */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob('../src/**/*.{ts,css}', { query: '?raw', import: 'default', eager: true }) as Record<
      string,
      string
    >
  ).map(([key, text]) => [key.replace(/^\.\.\/src\//, ''), text])
);

const FILES = Object.keys(SOURCES);
const TS_FILES = FILES.filter((file) => file.endsWith('.ts'));

function normalize(segments: string[]): string {
  const out: string[] = [];
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') out.pop();
    else out.push(segment);
  }
  return out.join('/');
}

/** 相对导入说明符 → 相对 `src/` 的模块路径；解析不到返回 null */
function resolveSpec(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = normalize([...from.split('/').slice(0, -1), ...spec.split('/')]);
  return [`${base}.ts`, `${base}/index.ts`].find((candidate) => candidate in SOURCES) ?? null;
}

/** 层名：`editor/model/*` → `model`；`editor/app.ts` → `APP`；`main.ts` → `main` */
function layerOf(rel: string): string {
  if (rel === 'main.ts') return 'main';
  if (rel === 'editor/app.ts') return 'APP';
  const match = rel.match(/^editor\/([^/]+)\//);
  return match ? match[1] : 'root';
}

interface Edge {
  from: string;
  to: string;
}

/** 抽运行时导入；`import type` 与「成员全带 type 前缀」的具名导入视为类型导入 */
function runtimeEdges(from: string): Edge[] {
  const source = SOURCES[from];
  const pattern = /(?:^|[\n;])\s*(?:import|export)\s+([\s\S]*?)\s*from\s*['"]([^'"]+)['"]/g;
  const edges: Edge[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const clause = match[1].trim();
    if (/^type\b/.test(clause)) continue;
    const named = clause.match(/^\{([\s\S]*)\}$/);
    if (named && named[1].split(',').every((item) => !item.trim() || /^type\b/.test(item.trim()))) continue;
    const to = resolveSpec(from, match[2]);
    if (to) edges.push({ from, to });
  }
  return edges;
}

const EDGES = TS_FILES.flatMap(runtimeEdges);

describe('依赖方向', () => {
  it('扫描器真的读到了依赖（自检，防止正则失效后规则空转）', () => {
    expect(FILES.length).toBeGreaterThan(60);
    expect(EDGES.filter((edge) => edge.from === 'editor/app.ts').length).toBeGreaterThan(40);
    expect(EDGES.filter((edge) => edge.from === 'editor/render/renderNode.ts').length).toBeGreaterThan(5);
  });

  it('editor/app.ts 只能被入口引用，其他模块不得反向依赖编排层', () => {
    // 两个合法入口：应用入口 `main.ts`、分发入口 `lib/`（对外工厂就是给编排层套的壳）
    const entry = (from: string) => from === 'main.ts' || from.startsWith('lib/');
    const offenders = EDGES.filter((edge) => edge.to === 'editor/app.ts' && !entry(edge.from)).map(
      (edge) => `${edge.from} → app.ts`
    );
    expect(offenders, '编排层不可被下层引用；需要外部能力时定义端口（interface）由调用方注入').toEqual([]);
  });

  it('model 不依赖 render / fragments / ui / api / storage / export / plugins', () => {
    const forbidden = new Set(['render', 'fragments', 'ui', 'api', 'storage', 'export', 'plugins']);
    const offenders = EDGES.filter((edge) => layerOf(edge.from) === 'model' && forbidden.has(layerOf(edge.to))).map(
      (edge) => `${edge.from} → ${edge.to}`
    );
    expect(offenders, '模型层必须能脱离编辑器独立运行；渲染 / 存储 / 片段库只能单向依赖模型').toEqual([]);
  });

  it('render 不依赖 app / ui / api / storage', () => {
    const forbidden = new Set(['APP', 'ui', 'api', 'storage']);
    const offenders = EDGES.filter((edge) => layerOf(edge.from) === 'render' && forbidden.has(layerOf(edge.to))).map(
      (edge) => `${edge.from} → ${edge.to}`
    );
    expect(offenders, '渲染层是 (节点, 上下文) → HTML 的纯函数；片段 / 素材 / 主题都应从 RenderContext 注入').toEqual([]);
  });

  it('api 不依赖 app / render / ui（门面只编排模型与端口）', () => {
    const forbidden = new Set(['APP', 'render', 'ui']);
    const offenders = EDGES.filter((edge) => layerOf(edge.from) === 'api' && forbidden.has(layerOf(edge.to))).map(
      (edge) => `${edge.from} → ${edge.to}`
    );
    expect(offenders).toEqual([]);
  });

  it('ui 不运行时依赖 api / storage / export / plugins / collab（界面只认得模型与端口）', () => {
    // 纯类型导入（`import type`）不算依赖：`ui/collabLayer.ts` 读 Peer / CollabConflict
    // 只是声明形状，不把协作实现拖进界面层。
    const forbidden = new Set(['api', 'storage', 'export', 'plugins', 'collab']);
    const offenders = EDGES.filter((edge) => layerOf(edge.from) === 'ui' && forbidden.has(layerOf(edge.to))).map(
      (edge) => `${edge.from} → ${edge.to}`
    );
    expect(offenders, '界面层要数据就让编排层通过 host / actions 送进来，不要自己伸手到存储或导出层').toEqual([]);
  });

  it('core 只依赖 model / commands / util（容器与 store 不认识 DOM、界面、插件）', () => {
    const allowed = new Set(['core', 'model', 'commands', 'util', 'root']);
    const offenders = EDGES.filter(
      (edge) => layerOf(edge.from) === 'core' && !allowed.has(layerOf(edge.to))
    ).map((edge) => `${edge.from} → ${edge.to}`);
    expect(offenders, '核心层一旦认识界面，DI 与 store 就无法在测试里独立跑').toEqual([]);
  });

  it('运行时导入不存在环', () => {
    const graph = new Map<string, string[]>();
    for (const edge of EDGES) graph.set(edge.from, [...(graph.get(edge.from) ?? []), edge.to]);
    const state = new Map<string, 0 | 1 | 2>();
    const stack: string[] = [];
    const cycles: string[] = [];
    const visit = (node: string): void => {
      state.set(node, 1);
      stack.push(node);
      for (const next of graph.get(node) ?? []) {
        const seen = state.get(next) ?? 0;
        if (seen === 1) cycles.push([...stack.slice(stack.indexOf(next)), next].join(' → '));
        else if (seen === 0) visit(next);
      }
      stack.pop();
      state.set(node, 2);
    };
    for (const file of TS_FILES) if (!state.get(file)) visit(file);
    expect([...new Set(cycles)], '模块初始化顺序会变脆；用回调 / 端口打断环').toEqual([]);
  });
});

describe('文件体积预算', () => {
  /**
   * 超过 600 行的文件必须在此登记，且**预算只降不升**。
   * 拆分后把数字改小；新文件超线却没登记会失败。
   */
  const LINE_BUDGET: Record<string, number> = {
    // P1 已把撤销栈与副作用管线搬到 core/，P2 把顶栏与页面栏搬到 ui/，这里只降不升
    // P4 曾上调到 4980（batch 约 50 行）；P3 批 3b 把类名/属性/文字三段搬到
    // ui/inspector-sections/ 后降回 4840；P5 设备表实例化 +13（字段、`breakpointLabel`、注释）
    // 页面设置搬进左栏「页面与图层」+ 页面设置抽屉（10 个字段 + 图片选择）
    // P7 lib 化：+9（`mode` 状态机字段 / 初始化 / commit·undo·redo 三处写守卫，
// 以及给宿主容器补 `.wp-app` 类——样式全挂在它上面，不能让宿主去猜）。
    // 这一笔是「对外发 lib」的必要成本：只读与预览模式必须在内核一层拦住写，不能靠宿主盖 CSS。
    // P12 CSS 分层：+2（injectBaseCss 把注入的 preflight 包进 `wp.preflight` 层，
    // 否则无层 preflight 会反压所有分层规则）
    // P13 协作：+37（attachCrdt / applyRemoteProject / crdt 字段与注释）
    // 无障碍第二轮：+10（选中播报的接线；播报实现本身在 ui/announcer.ts，这里只有 bindSelectionA11y 一处调用）
    // 协作撤销：+13（announceHistory 接线；冲突过滤与广播都在 collab/bridge.ts）
    // 协作可视化：+95（attachPresence / paintCollab / collabLabel 三处接线；
    //   高亮与面板本体在 ui/collabLayer.ts，这里只留「谁来画、什么时候画」）
    // 就地改字：+38（双击绑定、`inlineTextTarget` 判定、previewText/commitText 抽成私有方法
    //   供检查器与画布共用；DOM 与键盘在 ui/inlineText.ts，这里只有「接哪、能不能改」）
    // 图标拖拽：+12（`startDrag` 扩展点 + `drop()` 里 custom 分支；落点算法仍在 dnd/dragController.ts，
    //   插件只需在 onDrop 里写模型，不必各自造一套拖拽）
    // 2026-12-09 ADR-019：绞杀者抽取持续下降。
    // DI + store 接入 +7；commit 副作用声明化 -31；主题面板（约 270 行）搬进 ui/themePanel.ts；
    // 样式集面板（约 120 行）搬进 ui/styleSetPanel.ts；页面设置抽屉（约 160 行）搬进 ui/pageDrawer.ts；
    // 页面与图层面板（约 200 行）搬进 ui/pagesLayerPanel.ts。
    // 第三轮：selectedId / inspectorTab 改由状态树持有（+26 门面）；
    // 左栏交互搬进 ui/libraryRail.ts（187 行）、文件导入搬进 ui/fileIntakes.ts（140 行）、
    // 悬浮工具条与菜单搬进 ui/floatBar.ts（252 行）、检查器字段绑定搬进 ui/inspectorFields.ts（227 行）、
    // 自定义面板模板改成 ui/panelSection.ts 的纯函数（59 行）。
    // 第四轮：检查器外壳（页签编排 + 空态 / 属性 / 插件分支）搬进 ui/inspectorShell.ts（183 行）、
    // 两个片段对话框搬进 ui/pasteDialog.ts（98 行）与 ui/saveFragmentDialog.ts（106 行）；
    // viewportId / activePanel 也换成状态树访问器（+12 门面）。
    // 第五轮（状态唯一化 + 监听生命周期）：selectedPageId / revealedId / runtimeMode / previewDark
    // 四组访问器 +46，全局监听成对登记 teardown +4；换来「9 个状态键都是唯一数据源」与
    // 「销毁后 window 监听不再钉住实例」。
    // 第六轮：外壳骨架 + 档位分段控件 + 档位映射搬进 ui/shellHtml.ts（140 行）－56。
    // 第七轮：画布点击判定搬进 ui/canvasClick.ts（纯函数，73 行）、旧存档两段修复
    // 搬进 storage/legacyRepair.ts（147 行）－73。
    // 第八轮（API 面治理）：契约化一度把注释顶到 4133，靠压注释 + 抽出 RenderBatch
    // （batchDepth/batchPending/flushBatch/queueRender 四件套）回到 4113。
    // 预算值取 `split('\n').length`，比 `wc -l` 多 1（末尾换行）。
    // 基线 5370 → 4113，累计 −23.4%。
    'editor/app.ts': 4114,
    // P12 分层后这行只剩「索引」：12 条 @import + 一条层顺序语句。
    // 原先 3320 行的正文已按功能区切进 styles/ 下 11 个分片，故大幅下调。
    'editor/styles/editor.css': 40,
    // 图层树排序工具（选中行的上移 / 下移 / 拖拽把手 + 落点预告）落在同一层 `wp.pages`
    // 里，新增约 90 行；再往上就该按「页面」和「图层」拆两个分片了，先登记住。
    'editor/styles/pages.css': 647,
    // P5 批 3 之后：取值刻度 / 整类规则 / 变体表搬进同目录，runtime.ts 只留解析与生成
    'editor/tailwind/runtime.ts': 548,
    'editor/tailwind/exact.ts': 382,
    'editor/tailwind/scales.ts': 222,
    'editor/tailwind/variants.ts': 63,
    // P5 批 3 把 867 行的文案表按主题拆进 i18n/en/；en-ui.ts 只剩合并列表
    'editor/i18n/en-ui.ts': 40,
    'editor/i18n/en/elements.ts': 330,
    'editor/i18n/en/shell.ts': 275,
    'editor/model/theme.ts': 709
  };

  /**
   * app.ts 的 UI 模板/绑定方法只允许减少，不允许增加（绞杀者模式的回潮闸门）。
   * 基线取改造开始时实测值：View 基类落地后这些方法会逐一搬走，数字只降不升。
   * 新代码若要往 app.ts 加 UI 方法，必须先搬进 ui/ 或 features/ 下的 View。
   */
  const APP_UI_METHOD_BASELINE = { html: 21, bind: 13 };
  function countAppUiMethods(source: string): { html: number; bind: number } {
    const html = source.match(/^  private [\w]+\w*Html\s*\(/gm)?.length ?? 0;
    const bind = source.match(/^  private bind[\w]+\s*\(/gm)?.length ?? 0;
    return { html, bind };
  }

  const measured = FILES.map((file) => ({ file, lines: SOURCES[file].split('\n').length }));
  const over = measured.filter((entry) => entry.lines > 600);

  it('超过 600 行的文件必须登记', () => {
    const unregistered = over.filter((entry) => !(entry.file in LINE_BUDGET)).map((entry) => entry.file);
    expect(unregistered, '新增大文件要么拆开，要么在预算表里写明理由').toEqual([]);
  });

  it('已登记的文件不超预算（预算只降不升）', () => {
    const blown = over
      .filter((entry) => entry.file in LINE_BUDGET && entry.lines > LINE_BUDGET[entry.file])
      .map((entry) => `${entry.file}: ${entry.lines} > ${LINE_BUDGET[entry.file]}`);
    expect(blown).toEqual([]);
  });

  it('app.ts 的 UI 模板/绑定方法数只降不升', () => {
    const count = countAppUiMethods(SOURCES['editor/app.ts']);
    expect(
      count.html <= APP_UI_METHOD_BASELINE.html && count.bind <= APP_UI_METHOD_BASELINE.bind,
      `app.ts UI 方法回潮：html ${count.html}/${APP_UI_METHOD_BASELINE.html}，bind ${count.bind}/${APP_UI_METHOD_BASELINE.bind}；请搬进 ui/ 下的 View`
    ).toBe(true);
  });
});
/**
 * API 契约面守护。
 *
 * `editor.Nodes` 这类门面的类型必须是 `api/contracts.ts` 里的接口，不能是实现类。
 * 这条规则不守就会悄悄失效：把字段标回 `NodeManager` 编译一样过，但那一刻起
 * 那个 class 上每个 public 方法都成了对外承诺，改名/增删都是 semver 破坏。
 */
describe('API 契约面', () => {
  const PAIRS: Array<[file: string, cls: string, iface: string, field: string]> = [
    ['nodes.ts', 'NodeManager', 'NodesApi', 'Nodes'],
    ['blocks.ts', 'BlockFacade', 'BlocksApi', 'Blocks'],
    ['selection.ts', 'SelectionManager', 'SelectionApi', 'Selection'],
    ['undo.ts', 'UndoManager', 'UndoApi', 'Undo'],
    ['canvas.ts', 'CanvasManager', 'CanvasApi', 'Canvas'],
    ['modal.ts', 'ModalManager', 'ModalApi', 'Modal'],
    ['theme.ts', 'ThemeManager', 'ThemeApi', 'Theme'],
    ['styles.ts', 'StyleRuleManager', 'StylesApi', 'Styles'],
    ['traits.ts', 'TraitManager', 'TraitsApi', 'Traits'],
    ['devices.ts', 'DeviceFacade', 'DevicesApi', 'Devices'],
    ['project.ts', 'ProjectManager', 'ProjectApi', 'Project'],
    ['commands.ts', 'CommandFacade', 'CommandsApi', 'Commands']
  ];

  it('每个门面实现类都 implements 自己的契约接口', () => {
    const missing = PAIRS.filter(([file, cls, iface]) => {
      const source = SOURCES[`editor/api/${file}`] ?? '';
      // 允许泛型形参：`class CommandFacade<E> implements CommandsApi<E>`
      const declaration = new RegExp(`export class ${cls}(?:<[^>]+>)? implements ${iface}(?:<[^>]+>)?`);
      return !declaration.test(source);
    }).map(([file, cls]) => `editor/api/${file}: ${cls}`);
    expect(missing).toEqual([]);
  });

  it('app.ts 的门面字段标注的是契约，而不是实现类', () => {
    const app = SOURCES['editor/app.ts'];
    const wrong = PAIRS.filter(([, cls, iface, field]) => {
      if (app.includes(`readonly ${field}: ${cls}`)) return true;
      return !app.includes(`readonly ${field}: ${iface}`);
    }).map(([, , , field]) => `readonly ${field}`);
    expect(wrong, '字段标成实现类 = 那个 class 的每个方法都成了对外承诺').toEqual([]);
  });

  it('契约层是纯类型：contracts.ts 不产生运行时代码', () => {
    const source = SOURCES['editor/api/contracts.ts'] ?? '';
    expect(source).not.toBe('');
    expect(source).not.toMatch(/^export (class|const|let|var|function)\b/m);
  });
});
