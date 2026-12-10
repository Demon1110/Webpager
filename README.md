# webpager · 门户页面拖拽组装工具

独立 SPA 编辑器：把 HTML 片段拖进画布拼成门户页面，导出静态站点 zip。原生支持直接粘贴 Tailwind HTML（Tailblocks 一类站点）。

设计依据：[`docs/designs/2026-12-07-portal-page-builder/design_draft.md`](docs/designs/2026-12-07-portal-page-builder/design_draft.md)（v5，已批准）。实现可写范围见同目录 `handoff_boundary.md`。

## 技术栈

- Vite 5 + TypeScript 5（ES2022），无框架 / 无组件库 / 无路由库
- 单文档架构：节点树是唯一真源，画布 `#wp-canvas` 是它的投影；编辑器外壳为普通 DOM + 一套设计 token
- 自研 Tailwind 运行时（`src/editor/tailwind/runtime.ts`）：按需生成工具类写进 `<style data-tw>`，导出时原样快照为 `css/utilities.css`，不依赖外网 CDN
- 视觉：Flat Design + Teal 主色（`--wp-primary: #0F766E`，与白字对比 5.9:1）+ 纯系统字体栈（不引任何网络字体），窄屏 ≤1023px 单列堆叠
- 测试：Vitest（jsdom）单测 + Playwright 真浏览器 e2e（含 axe-core 无障碍扫描）
- 许可：Apache-2.0（见 `LICENSE`、`CHANGELOG.md`）

## 命令

```bash
npm install
npm run dev        # 本地开发
npm run build      # 构建应用（SPA）
npm run build:lib  # 构建可被外部集成的 lib（dist-lib/）
npm run typecheck  # 类型检查
npm test           # 单测（jsdom）
npm run test:e2e   # 真浏览器 e2e（Playwright，系统 Edge/Chrome，无需下载浏览器）
npm run verify     # 类型 + 单测 + lock 体检 + lib 构建 + 包内容校验，一条命令过闸
npm run check:lock # 只查 package-lock 的 resolved 是否都指向官方 registry（镜像地址会让 npm 12 的 ci 直接失败）
npm run check:pack # 只跑包内容校验：exports 的每个路径是否真在 npm pack 的清单里
npm run verify:all # 再加 e2e
npm run measure:css # 首屏 CSS 实测：分片体积 + 浏览器命中率（写 docs/metrics/first-screen-css.json）
npm run frag:new -- <id>   # 生成片段目录骨架
```

## 发版

发布由 `.github/workflows/release.yml` 手动触发（Actions → Release → Run workflow，选 patch/minor/major），流程是**先升版本、再全量测试、全部通过才落库**：

1. `prepare` 跑 `scripts/bump-version.mjs`：同步 `package.json`、`package-lock.json`（两处）和 CHANGELOG 的 `[未发布]` 标题，tag 已存在直接拒绝；
2. `checks` 在新版本号上跑 `npm run verify` + Chromium e2e；
3. `publish` 用刚验过的 `dist-lib` 打 tarball 并 `npm publish`，身份走 **npm Trusted Publisher**（GitHub OIDC），仓库里不存任何 npm token，provenance 自动生成；
4. `release` 最后才提交版本变更、打 tag、创建 GitHub Release 并附上同一个 tarball。

任何一步失败都不会在分支上留下「只改了版本号」的提交，也不会产生 tag。发版前唯一需要人做的事：在 `CHANGELOG.md` 顶部写一节 `## [未发布]`（脚本刻意不允许「没有变更说明」的发布）。

本地等价操作：`node scripts/bump-version.mjs --bump patch --dry-run` 先看会变成什么版本；只想发 GitHub Release 不碰 npm 就把 `publish_to_npm` 关掉。Trusted Publisher 出问题时勾上 `use_token` 可以退回 `NPM_TOKEN` secret（需要一个带 bypass 2FA 的 granular token）。

e2e 单独在 `.github/workflows/e2e.yml` 里手动触发（真浏览器慢，不挂在每次 push 上；发版流水线里仍会自动跑一遍）。

## 作为库集成（lib）

编辑器内核可以嵌进任意前端项目，运行时零依赖。架构与取舍见
[`docs/arch/2026-12-08-lib-and-patterns.md`](docs/arch/2026-12-08-lib-and-patterns.md)。

```bash
npm run build:lib     # → dist-lib/{webpager.js, webpager.umd.cjs, webpager.css, types/}
```

```ts
import { createEditor } from '@demon1110/webpager';
import '@demon1110/webpager/style.css';        // 或 createEditor(el, { injectStyles: true })

const editor = createEditor('#editor', {
  project: savedJsonOrObject,       // 可选：.wp.json 文本或 Project 对象
  locale: 'zh-CN',
  mode: 'edit'                      // 'edit' | 'readonly' | 'preview'
});

await editor.ready;
editor.on('editor:change', ({ patches }) => autosave(patches));
editor.setMode('readonly');         // 运行期整体转只读（写入口在内核层被拦，不靠 CSS）
editor.dispose();                   // 移除 DOM / 浮层 / 样式（引用计数回收）
```

### 素材存储：本地持久化 / 远端图床

素材字节与工程 JSON 分开存：工程里只有 `AssetMeta`（文件名、尺寸、alt），字节默认落 IndexedDB 并按 **SHA-256 内容指纹去重**，刷新页面后自动回填。

```ts
import { createEditor, httpAssetStorage } from '@demon1110/webpager';

const editor = createEditor('#editor', {
  storage: { autoRestore: true },
  assets: {
    persist: true,                                   // 默认 true；false = 只留内存
    dbName: 'webpager-assets',                       // 库名是存档契约，一般不用改
    remote: httpAssetStorage({                       // 可选：上传换 URL，不再本地存字节
      url: '/api/upload',
      headers: async () => ({ Authorization: `Bearer ${await token()}` }),
      pick: (json) => (json as { data?: { url?: string } }).data?.url ?? null
    })
  }
});

// OSS / S3 签名直传：自己实现一个 upload 即可
const ossStorage = {
  async upload(blob: Blob, ctx: { fileName: string; hash: string }) {
    const key = `assets/${ctx.hash}-${ctx.fileName}`;
    await client.put(key, blob);                      // 你的 SDK
    return { url: `https://cdn.example.com/${key}` };
  }
};
```

远端上传失败不会阻断入库：字节退回本地 IndexedDB，并用 toast 报出原因。素材库面板还能直接用链接入库（只存地址），检视器「图片」段可以在素材与手填链接之间切换。

| 产物 | 用途 |
| --- | --- |
| `webpager.js` | ES module（Vite / webpack / Rspack），含内核 + `zh-CN` 内置文案 |
| `webpager.umd.cjs` | UMD，全局名 `Webpager`，`<script>` 直出 |
| `webpager.css` | 独立样式；也可 `injectEditorStyles()` 由 JS 注入 |
| `@demon1110/webpager/locales/en` | 英文语言包（约 45KB 独立 chunk，不引就一个字节都不下） |
| `@demon1110/webpager/collab` | 协作 CRDT 内核（50.6 KB / gzip 17.6 KB），只有多人同时编辑的宿主才引 |
| `@demon1110/webpager/ai` | 提示词 → 页面/组件的生成管线（59.8 KB / gzip 19.6 KB），接 AI 的宿主才引 |
| `@demon1110/webpager/plugins` | 插件集合（`notes` / `stats` / `icons`，44.6 KB / gzip 15.5 KB），初始化时挑要装的 |
| `@demon1110/webpager/style/*.css` | 12 个 `@layer` 分片，按需引入（用法见下） |
| `types/` | `.d.ts`，`exports` 已声明，TS 开箱可用 |

### 按需引入样式

`webpager.css` 是 12 个分片的全量拼合。只想要编辑器的骨架、不要主题面板那几十 KB，就按需取：

```ts
import '@demon1110/webpager/style/tokens.css';   // 必须有：--wp-* 令牌，其它分片全靠它
import '@demon1110/webpager/style/base.css';     // 三栏骨架、顶栏、按钮
import '@demon1110/webpager/style/canvas.css';
import '@demon1110/webpager/style/inspector.css';
```

分片清单与依赖：`tokens` 是所有人的前置，其余 11 个互不依赖，只依赖 `tokens`。**层顺序写在样式表里，引入顺序无所谓** —— 每个分片开头的 `@layer …;` 语句都一样，谁先到都一样。

层序（从低到高）：`wp.preflight → wp.tokens → wp.base → wp.rail → wp.modal → wp.canvas → wp.inspector → wp.drawer → wp.floatbar → wp.style-panel → wp.feedback → wp.pages → wp.mode`。

**一条必须知道的坑**：`@layer` 里的规则，优先级低于宿主**未分层**的规则。如果你的项目有 `button { background: none }` 这类没进层的 reset（Tailwind Preflight 就是一个），它现在会压过编辑器的按钮样式。两种解法，任选其一：

```css
/* A. 把自己的 reset 也分层（推荐，一行搞定，层声明必须在使用之前） */
@layer reset;
@layer reset { button { background: none; } }

/* B. 让编辑器赢回来 */
@layer wp.mode { button.wp-btn { background: var(--wp-primary); } }
```

编辑器自己注入的 preflight（`styles/base.ts`）已经包在 `wp.preflight` 层里，所以它不会反压自己的按钮 —— 只是它挡不住**你**的无层 reset。

**能省多少（实测，不是估）**：`npm run measure:css` 会给两份数——静态口径（每片 raw / gzip / brotli）和浏览器口径（进页面后按 `@layer` 逐条规则 `querySelector` 判命中）。当前结论：

- 全量 `webpager.css` 70.1 KB，gzip **15.5 KB**、brotli 12.9 KB；只看 raw 会三倍高估成本。
- 只读/预览场景（`tokens+base+canvas+mode`）gzip **8.0 KB**，省掉 48.6%。
- 空工程首屏里 **`pages`(0%)、`feedback`(0%)、`modal`(0%)、`drawer`(0%)** 一条规则都没命中——页面面板、toast、弹窗、抽屉都是「点一下才出现」；四片合计 raw 17.8 KB / gzip 约 6.9 KB。
- 反过来 `base`(81%)、`canvas`(79%)、`inspector`(70%)、`rail`(69%) 是真正的首屏，砍了立刻变形。

明细与原始数据：`docs/metrics/first-screen-css.json`，取舍见 ADR-014。

三条约束（都给宿主留了出口）：

- 样式只作用于 `.wp-app` / `.wp-portal`，不改宿主的 `html` / `body`；容器高度用 `--wp-app-height` 覆盖默认的 `100dvh`。
- 浮层（弹窗 / 抽屉 / toast）挂在实例自己的 `.wp-portal` 里，同页多个编辑器互不干扰；Esc 只关栈顶弹窗。

### 多人同时编辑（CRDT）

两个人同时改同一份工程时，用 `attachCrdt`；一人写、其他人看用 `attachSync`（更轻）。

**CRDT 内核在子入口 `@demon1110/webpager/collab`，不在主包里** —— 不用协作的宿主一个字节都不用下（主包因此回到 561.2 KB，`collab.js` 单独 50.6 KB / gzip 17.6 KB）：

```ts
import { createEditor } from '@demon1110/webpager';
import { CrdtSync } from '@demon1110/webpager/collab';

const editor = createEditor('#editor', { project });
const sync = new CrdtSync({
  selfId: 'alice',
  project: editor.currentProject(),        // 两端必须同源
  transport: { send, subscribe },          // WebSocket / BroadcastChannel 都行
  apply: (merged) => editor.applyRemoteProject(merged)
});
editor.attachCrdt(sync);
sync.start();
```

行为边界：结构（增删改移）可并发合并，字段按「谁更新谁赢」逐字段合并，
**同一段文字同时改是字符级合并**（每人敲的字都保留，不会整段互相覆盖）；
撤销仍只撤自己的命令，但撤销会广播出去，且**跳过别人在我之后改过的节点**（跳过的条数用 toast 提示）；
删掉的节点与字符只标墓碑，长会话可用 `sync.compact()` 回收；多端请用 `sync.compactSafe()`——
它按「所有端都确认到哪」的**版本向量水线**回收（`sync.watermark()` 可以看当前水线，
`{}` 表示还有端没上报、暂时不回收）；
断线期间的改动进 outbox（默认落 localStorage），重连 `sync.flush()` 补发，`sync.pending` 看还欠多少条；
两人在同一位置同时插入时，画布给两端加虚线框、右上角面板提供「保留我的 / 保留对方的 / 都留着」，
不自动替你选。细节与取舍见 `docs/arch/2026-12-08-collaboration.md`。

在线状态与协同光标另走一条通道（**不**进 CRDT，避免每帧的光标推高时钟、让撤销的冲突基线失效）：

```ts
import { PresenceChannel } from '@demon1110/webpager/collab';

const presence = new PresenceChannel({ selfId: 'alice', label: '阿丽', send, subscribe });
editor.attachPresence(presence);
presence.start();                 // 心跳 3s、超时 9s、状态节流 120ms
```

编辑器会把当前选中节点作为光标位置上报，画布上对方所在的那一段用他的颜色描边，面板里列在线成员。

想由**服务端**统一决定「什么时候可以回收」，就在服务端持一个 `WatermarkTracker`：每个连接把收到的 `ack` 喂给它，算出来的水线推给所有端：

```ts
import { WatermarkTracker } from '@demon1110/webpager/collab';

const tracker = new WatermarkTracker({ self: 'server' });   // timeoutMs 默认 15s

// 收到某端的 { kind: 'ack', from, vector } 时
tracker.report(from, vector);
// 广播给所有端（走你自己的应用通道）
io.emit('watermark', tracker.watermark());

// 客户端收到之后
sync.compact(watermark);     // 水线覆盖不到的墓碑会留着，下次水线上移再收
```

水线是 `{replica → clock}` 的**逐分量最小**，不是标量最小值——两个端各自的第 12 号 op 毫无关系，
比大小会把「大家都到过 12」误当成「大家都见过彼此的前 12 条」。连上但还没上报的端以空向量登记，
会把水线拉到 0：宁可不回收，也不删掉别人还没收到的字符。

超大工程（十万级节点）频繁合并时，别每轮都 `projectFromDoc` 全量重建，用增量投影器——它只重建「变了几层、几个兄弟」，其余子树直接复用：

```ts
import { seedDocFromProject, ProjectProjector } from '@demon1110/webpager/collab';

const doc = /* 你的 CollabDoc */;
const projector = new ProjectProjector(doc);   // 订阅 doc 的变更，自动标脏
const project = projector.project();           // 第二次起只重建脏路径
projector.stats;                               // { rebuilt, reused, pages }，看这次重建了多少
```

拿到的是**只读视图**：共享子树同时存在于上一版 `Project` 里，不要就地改。需要可变副本就传 `{ share: false }`（退回全量重建）。
- `mountEditor()` 的老用法不变；`createEditor()` 只是外面那层工厂 + 门面。

### 能力探测（SSR / 老浏览器）

`createEditor()` 第一行会做一次同步能力探测，缺东西时抛的是「缺什么 + 怎么修」，而不是崩在 `document.querySelector` 上：

```ts
import { isSupported, getSupportReport, assertSupported } from '@demon1110/webpager';

if (!isSupported()) console.warn(getSupportReport().missing);  // ['CSS.escape', ...]，不抛错
```

四项硬依赖：`document`、`PointerEvent`、`CSS.escape`、`structuredClone`。SSR 环境请在 `onMounted` / `useEffect` 里再挂载。

### 英文界面（按需分包）

```ts
import { createEditor } from '@demon1110/webpager';
import { EN_MESSAGES } from '@demon1110/webpager/locales/en';

createEditor('#editor', { locale: 'en-US', messages: { 'en-US': EN_MESSAGES } });
```

自己改文案也行：`EN_MESSAGES` 就是普通对象，`{ ...EN_MESSAGES, '导出站点': 'Publish site' }` 覆盖几条再传即可。

### AI 生成（`@demon1110/webpager/ai`）

**模型只产 HTML，不产节点 JSON**：生成的片段走和「粘贴 HTML」完全相同的安全通道（净化 → 单根校验），再交给你决定插不插。密钥不进浏览器，`transport` 是唯一出口（默认打到同源 `/api/wp/ai`，由你的后端补 key）。

```ts
import { createFetchTransport, generateHtml, fragmentFromAiHtml } from '@demon1110/webpager/ai';

const result = await generateHtml({
  prompt: '做一个三列定价表，浅色系',
  transport: createFetchTransport({ endpoint: '/api/wp/ai' }),
  onChunk: (_delta, text) => (preview.textContent = text)  // 流式预览
});

if (!result.ok) return toast(result.message);          // E-AI-TIMEOUT / E-AI-TRANSPORT / E-AI-MULTIROOT …
if (result.warnings.length) console.info(result.warnings); // 例如未知工具类：不阻断，只是它们不会生效

const fragment = fragmentFromAiHtml({ name: '定价表', html: result.html! });
// 之后照常 editor.command('fragment:insert', { fragmentId }) 或自己 insertNodes
```

- 失败一律走 `result.code`，不抛异常：UI 需要的是「显示什么」。
- 生成结果**进撤销栈前**是你的决定；`fragmentFromAiHtml` 只是把它变成可插入的片段记录。
- 校验失败会把问题清单回灌模型重试一次（`limits.maxRepair`，默认 1），仍失败就返回 `ok: false` 并带上原文，不做无上限重试。
- 想给模型看主题令牌与已有片段：传 `brief: { themeTokens, breakpoints, fragments }`；「改写选中区块」传 `selectionHtml`。
- 规划、取舍与分期见 `docs/arch/2026-12-09-ai-generation.md`；接线细节见 `docs/impl/ai-generation.md`。

### 插件集合（`@demon1110/webpager/plugins`）

插件都在一个子入口里，`plugins` 的键就是插件 id，**想装哪个装哪个**——`config.plugins` 本来就接受对象，所以「初始化时动态选择」就是拼数组：

```ts
import { mountEditor } from '@demon1110/webpager';
import { plugins } from '@demon1110/webpager/plugins';

const flags = await loadFlags();               // 你自己的开关：租户配置 / 白名单 / 环境变量
mountEditor(host, project, {
  plugins: [flags.icons && plugins.icons, flags.stats && plugins.stats].filter(Boolean),
  pluginsOpts: { icons: { defaultPrefix: 'lucide', defaultColorClass: 'text-indigo-500' } }
});
```

- 只要图标、不要示例插件：`plugins: [plugins.icons]`；要懒加载到「用户点开才下载」，传 loader 而不是对象：
  `plugins: [() => import('@demon1110/webpager/plugins').then((m) => m.plugins.icons)]`。
- 具名导出同样可用（`elementsPlugin` / `iconsPlugin` / `statsPlugin` / `notesPlugin`），集合只是给人少记几个名字。
- **左栏「任意元素」是插件，不是内置面板**：不装 `plugins.elements` 就没有这个标签页。面板内容、点击插入、
  标签名校验都归插件，插入走内置命令 `element:insert`，另可用 `editor.runCommand('elements:insert', 'figure')`；
  选项 `{ label, order, tags }` 可换标题、换位置、换常用标签。插进去的是空节点，画布先给一块虚线占位
  （`data-wp-drop` + CSS `:empty`），有内容后自动消失，导出里没有这段装饰。
- **不能运行时热插拔**：`PluginManager` 只 `activate()` 一次，没有单条 `deactivate`；中途开关插件得 `editor.destroy()` 后重建。
- 新增插件时在 `src/editor/plugins/index.ts` 登记两行（具名导出 + `plugins` 表）；要在子入口给具名导出，
  再在 `src/lib/plugins.ts` 的 `export { … }` 里补一行（`api-surface` 的快照会跟着变）。

### 框架适配（`@demon1110/webpager/react` / `/vue` / `/element`）

三个薄适配层，各 20–40 行，`react` / `vue` 走 `peerDependencies`（都不装也能用主入口）。

```tsx
// React：mode 是受控的，组件只同步不自己改
import { WebpagerEditor, useWebpager } from '@demon1110/webpager/react';
<WebpagerEditor options={{ locale: 'zh-CN' }} mode={readonly ? 'readonly' : 'edit'} height={720} onReady={(i) => {}} />;
```

```vue
<!-- Vue：emits ready / mode-change -->
<WebpagerEditor :options="{ locale: 'zh-CN' }" :mode="readonly ? 'readonly' : 'edit'" @mode-change="(e) => (readonly = e.mode === 'readonly')" />
```

```html
<!-- Custom Element：defineWebpagerElement() 幂等注册，事件 bubbles + composed -->
<wp-editor mode="readonly" height="720"></wp-editor>
```

`el.options = { project }` 直接给工程对象，`src` 属性让它自己去 fetch；事件 `wp-ready` / `wp-mode-change` / `wp-change` / `wp-error`。

### 主题定制（`applyTheme` + `--wp-*`）

31 项令牌（颜色 / 间距 / 圆角 / 字体 / 布局）在 `src/editor/styles/tokens.css`，元数据在 `lib/theme.ts`：

```ts
import { applyTheme, TOKENS, listTokens } from '@demon1110/webpager';
applyTheme(document.documentElement, { '--wp-accent': '#0ea5e9' });  // 未知令牌告警后忽略
```

三种覆盖方式（`tokensToCss` / 行内变量 / 换一份 `webpager.css`）与完整令牌表见
[`docs/arch/2026-12-08-tokens.md`](docs/arch/2026-12-08-tokens.md)。

## 目录

```
src/editor/
  core/         生命周期阶段机、运行模式状态机（edit/readonly/preview）、类型化事件总线、命令注册表、插件管理器（懒加载/软依赖/激活快照）、插槽注册表、改动合并、配置解析、装饰器与代理工具箱（无 DOM 依赖）
  plugins/      示例插件（stats：命令 + 顶栏插槽 + 事件计数；notes：检查器页签 + 片段库分组 + 悬浮工具条 + 菜单）
  model/        数据模型（Project / Page / Node / AssetMeta，§5.1）；id 规则与路径解析；节点工厂（NodeFactory）与树迭代器（treeIterator）
  tailwind/     类名解析 + 运行时 CSS 生成（classGroups / palette / parseUtilityClass / runtime）
  render/       renderNode / renderDocument / 意图落地 / 覆盖类 CSS（§6.2）
  commands/     Patch 与统一应用器（撤销，§5.12）
  sanitize/     粘贴净化两套白名单（§5.5）
  validate/     校验码表（§6.1）
  export/       产物组装 + 最小 zip 写入（§5.9）
  fragments/    内置片段清单与模板引擎；`expand.ts` 把组件展开成普通节点树（§5.10）
  style/        CSS 原生属性 schema（`cssProps.ts`）与标签专有属性 schema（`attrsSchema.ts`），面板唯一来源
  motion/       入场动效：预设/触发/时长常量与导出用 MOTION_CSS / MOTION_JS（§5.2 / §6.5）
  dnd/          Pointer Events 拖拽与落点 / slot 规则（§5.6）
  storage/      IndexedDB 存档与工程 JSON 导入导出（§6.6）
  geometry/     几何指纹四档采集（§6.2）
  assets/       图片导入与 webp 转码（§6.4）、字节仓库（IndexedDB + 内容去重 + 远端存储）
  styles/       base.css 常量、preflight、编辑器外壳样式（editor.css 只作用于 .wp-app/.wp-portal）、demo 用 host.css
lib/           对外入口：createEditor 工厂 + 样式注入 + 导出白名单
tests/          单测（含 12 组 XSS payload、slot 路径、JSON 往返、lib 与设计模式）
```

## 当前进度

已实现：

- **对外 lib**：`createEditor()` 工厂 + 门面、`@demon1110/webpager/react|vue|element` 三种适配、`applyTheme` 令牌层、`dispose()` 收口样式与浮层（详见上文与 `docs/arch/2026-12-08-tokens.md`）
- **运行模式**：`edit / readonly / preview / destroyed` 状态机，写入口在内核层拦、UI 侧同步 `data-wp-mode` / 只读角标 / 光标 / 交互控件降级；模式切换用 `role=status` 活区播报（`aria-readonly` 挂在 `div` 上是非法属性，会被 axe 判 `aria-allowed-attr`）
- **结构化能力**：`storage/migrations.ts` schema 迁移链（当前版本 1、迁移表为空但机制已立）、`ui/canvasPatch.ts` 按 `data-wp-id` 的节点级增量渲染、`core/sync.ts` 协作同步接缝（seq/vector/回声丢弃，**不是 CRDT**，见 `docs/arch/2026-12-08-collaboration.md`）
- **发版面**：Apache-2.0 `LICENSE`、`CHANGELOG.md`（0.x 语义：minor 即破坏点，当前 `0.3.1`）、`tests/api-surface.test.ts` 导出快照（防手滑改公开面，且锁住「协作符号不在主包」）、`isSupported()` 能力探测、英文语言包分包、字体纯系统栈、`npm run check:pack` 包内容校验（`exports` 的每个路径都要真在 tarball 里）、`.github/workflows/ci.yml`（Node 22/24 × `verify` + tarball 装进空项目冒烟）、`.github/workflows/release.yml`（手动发版：bump → verify + e2e → npm Trusted Publisher 发布 → 提交打 tag）
- **无障碍**：axe 三态零违规；模态打开时背景 `inert`（读屏虚拟光标也进不去）；选中变化经唯一的 `aria-live` 活区播报「已选中 h2 · 第 2 层 · 「…」」；**画布节点本身仍不可聚焦**（需改交互模型），清单见 `docs/arch/2026-12-08-a11y.md`
- **测试分层**：78 文件 / 738 例 jsdom 单测 + 24 例 Playwright 真浏览器 e2e（三栏布局、分栏拖动、拖拽落点与同父下移、横向网格插列、Esc 取消、只读不起拖、增量更新、dispose 无残留、**axe 无障碍三态扫描**、首屏 CSS 命中率实测、**几何指纹零漂移与测量后还原**、**素材落盘后刷新仍在 / 内容去重 / 链接入库**、**无尺寸资产的图不再造成整块几何假偏差**、**粘贴第三方片段（Tailblocks hero）后指纹零漂移且导出不被 E-ALT 误拦**）

- 数据模型与 id 规则；`Project`/`Page`/`ElementNode`/`TextNode` 契约
- 类名 token 解析：variants / utility / value / arbitrary，`rounded-t` 等方位族按最长匹配
- 意图落地分工：Tailwind 节点改写间距/gap/对齐/圆角类，颜色与背景落 `.wp-n-<id>` 覆盖类
- 渲染：同一 `renderNode()` 服务画布与导出；编辑模式带 `data-wp-id`（片段实例挂在模板根元素上），导出不带
- 命令与撤销：`Patch` + `PatchSnapshot`，支持 children 与 slot 两种容器；`undo(do(p))` 深比较相等
- 粘贴净化：12 组 XSS payload 全剥离；button → span/a 转换并计数；`target="_blank"` 补 rel
- 校验：E-ALT / E-DUPID / E-DUP-PATH / E-NAV-LINK（含锚点）/ E-FRAG-MISSING / E-FRAG-PARAM / W-FRAG-PARAM / E-PARSE / E-RENDER / E-SNAPSHOT / E-GEOMETRY / E-NODE-LIMIT / E-PROJECT-SIZE / E-CSS-BYTES / W-CSS-BYTES / W-EXT-SRC / W-NAV-LABEL / W-SLOT-EMPTY / W-TW-UNDEFINED / W-ASSET-TOTAL / W-IMG-NOSIZE
- 导出：`site.zip`（html + css/{base,fragments,utilities,site} + js/ + assets/ + report.json），固定时间戳保证两次导出字节一致；导出前自动跑一次几何指纹，>4px 直接阻断
- 导航：`Project.nav` 是唯一真源，`<nav data-wp-nav="inline|stack|drawer">` 占位由 `injectNav()` 填充；检查器可增删改两级导航项，顶部导航 / 页脚 / 移动抽屉一次改动三处同步
- 多页：画布上方页面标签，最多 3 页，可改标题与站内路径；`/` → `index.html`，其余按路径平铺导出
- 撤销栈覆盖三类改动：节点 patch、导航快照、页面快照
- **Tailwind 运行时**：22 族色板（含 `/透明度` 修饰）＋ 完整间距刻度（含 `0.5`/`1.5`…`96`、`px`、`auto`）、比例宽高（`w-1/2`…`11/12`）、`container`、`space-x/y`、`divide-x/y`、`ring`、渐变（`bg-gradient-to-r` + `from-*/via-*/to-*`）、`aspect-*`、`line-clamp-*`、`order-*`、过渡/位移/缩放/旋转、`text-*`/`bg-*`/`border-*`/`shadow-*` 系列；支持任意值（`w-[37%]`、`text-[13px]`、`bg-[#0d9488]`）、负值（`-mt-4`、`-translate-x-1/2`）、`!important`（`!mt-0`）与变体（`sm|md|lg|xl|2xl|max-md|dark|print|hover|focus|active|focus-visible|disabled|group-hover|peer-hover|first|last|odd|even`）。没有 preflight，所以设边框宽度的规则会自动补 `border-style: solid`；画布顶栏显示「N 类名 · M 生效」，鼠标悬停列出未生成规则的类名（已排除 `wp-` 自身命名空间）。导出时按**全部页面**收集类名生成 `css/utilities.css`，不是只快照当前页
- 片段模板引擎：`{{param.x}}` 与 `<slot name>`，根元素自动补 `wp-f-<id>-<hash8>` 作用域类
- 8 个内置片段：顶部导航、主视觉、特性卡片、图文区块、文本块、轮播、移动端抽屉、页脚（含 2 个 ≤2KB 脚本）
- 16 个基础组件：布局（容器 / 两栏 / 分隔线）、文字（标题 / 段落 / 小字说明）、按钮（主 / 次）、链接、图片、视频、表单（输入框 / 多行文本 / 下拉选择 / 复选框 / 单选组）；片段库按“基础组件（分类网格）/ 内置片段 / 自建片段”三段组织，搜索会连带收起空分类
- 拖拽：画布上**直接按即拖**（拖的是按下点所在的整段），片段库 → 画布、落到片段实例自动进 slot（组名 + maxItems 校验）；拖动时全局 `grabbing` 光标、跟随 ghost 卡片（带「Esc 取消」提示，无落点时转红）、源节点淡出，落点容器虚线高亮 + 路径标签，插入线压在缝隙正中（横排容器里画成竖线）；`Esc` / 失焦 / `pointercancel` 都能中途退出，指针停在画布上下沿自动滚动（说明见 `docs/impl/drag-feedback.md`）
- 存档与导入导出：IndexedDB 防抖存档（失败降级内存模式并标状态）、`.wp.json` 导入前全量校验（版本/路径/节点数/大小）
- 图片：位图统一转 webp（长边 1920、不放大、q0.85）、SVG 原样、`alt` 待确认状态
- 几何指纹：375/768/1024/1280 四档 iframe 实测，**宽度与画布断点档一起切**（画布的工具类按 `data-wp-bp` 生效，只改宽度会量出整列位移的假偏差），坐标以页面根为原点，输出 ≤1px / 1–4px / >4px 三档
- 编辑器外壳：顶栏固定，左中右三栏各自独立滚动（`min-height:0` + `overscroll-behavior: contain`），页面本身不滚动；≤1023px 退回单列并交回页面滚动
- 节点操作：选中后画布右上角浮出 GrapesJS 式工具条 `↑ ✥ ⧉ ✕ ⋯`（选中父级 / 拖动排序 / 复制 / 删除 / 更多菜单）；工具条 fixed 定位、随滚动跟随并在顶部滚出时吸附到可视区顶边，“⋯” 菜单含上移、下移、选中父级、插入图片、删除；`Delete` / `Backspace` 同样删除选中节点（输入框、下拉、可编辑区内不触发）；插入或选中后画布只滚动自身把节点带进视野
- 拖拽落点：边缘带（30% 夹 12px 起、最多 45%）由外向内判「插到前/后」，容器中间按**缝隙距离**算下标——横排 `grid`/`flex` 按 X、纵向堆叠按 Y，可精确插到任意两个区块之间；同父下移的下标按「就位后的真实下标」换算，撤销对称（口径见 `docs/arch/2026-12-09-drag-drop.md`）
- 画布内链接与提交按钮只用于选中：点击 `<a>`、`<button>`、`input[type=submit]`、`label[for]` 会 `preventDefault`，不会真的跳转或提交（否则编辑状态会丢）
- 检查器：右侧分「页面设置 / 元素设置」两个页签——页面页签放页面标题、路径、删除本页与站点导航；元素页签放样式 / 标签属性 / 文本 / 快捷样式 / 动效 / 更多。选中对象变化时才自动切页签，手动切到页面设置后重绘不会被弹回；未选中节点时元素页签置灰。点画布空白（页根）视为未选中，直接回到页面设置
- 选中节点时标题旁仍是常驻「上移 / 下移 / 复制 / 删除」小图标（工具条滚出视口时的稳定入口）
- 编辑器外壳：三栏工作台 + 设计系统 token，含响应式、可见 focus、`prefers-reduced-motion`
- 自建片段：粘贴任意 Tailblocks 风格 HTML → 净化（脚本/style/iframe 剥离并计数）→ 单根校验 → `{{param.x}}` 自动登记为文本参数 → 存进 localStorage；片段库分“内置 / 自建”两组，被引用的片段禁止删除；参数输入实时预览画布
- **另存为片段（反向出口）**：选中任意节点 → 检查器“更多”或悬浮工具条 `⋯` 里的“另存为片段”，把当前节点连同整棵子树收进自建片段库。落地细节：覆盖类里的声明（意图 + 面板样式）回收成元素 `style` 属性，保证片段 HTML 自带样式；`wp-n-*` 覆盖类名与 `wp-f-*` 作用域类名会被剔除（它们在片段里没有对应 CSS）；`data-wp-nav` 保留成空占位，插入后仍由站点导航填充；`data-wp-id` 等编辑器私有属性全部抹掉；弹窗里可改名称与分组，并预览模板 HTML 与“元素数 / 带内联样式数”，支持“仅存入”与“存入并插入画布”
- 导出白名单按“内置 + 自建”全集判定，自建片段随站点一起导出
- 几何指纹覆盖全部页面：逐页把画布切到目标页测量后还原，导出前自动跑，任一页 >4px 都阻断
- 入场动效：5 预设（上浮淡入 / 淡入 / 轻微放大 / 从右滑入 / 从左滑入）× 3 触发（载入 / 滚动进入 / 悬停）+ 延迟 0–2000ms、时长 200–1200ms（均 50ms 步长）+ 3 种缓动 + “只播一次”；检查器面板写入 `ElementNode.anim`，只在导出时落 `data-wp-*` 属性，画布保持静态终态（指纹不受影响）
- **响应式隐藏**：`ElementNode.hidden: Breakpoint[]`（`sm|md|lg|xl`），检查器「响应式隐藏」面板四个勾选框；导出成媒体查询（`sm <640` / `md 640–1023` / `lg 1024–1279` / `xl ≥1280`，按档位顺序 + nodeId 排序保证字节稳定）；画布切到 375/768/1024/1280 档即按 `data-wp-hidden` 预览，“自适应”档显示全部节点，被隐藏的选中节点用虚线轮廓露出以便继续编辑。与类名 `sm:hidden` 是两套机制，面板检测到类名已设隐藏时给出冲突提示
- 导出动效：页面里有动效节点才产出 `js/motion.js`（约 1.7KB，≤3KB），并在 `<head>` 同步注入脚本；脚本先给 `<html>` 加 `wp-motion`，初值只写在它之下——脚本缺失、被拦或 `prefers-reduced-motion: reduce` 时元素直接显示终态，没有“白屏等动画”风险
- 节点复制：检查器“结构”里一键复制子树（含片段参数、插槽内容、动效），副本重新分配全部 id 并紧跟原节点插入，可撤销
- **万物皆节点**：组件与片段插入时不再建“实例节点”，而是把模板（已填参数）渲染成 HTML 再解析成普通节点树——插入后每个元素都能单独选中、拖拽、改样式和属性；根节点只留 `sourceFragmentId` 作溯源，导出时据此收集片段脚本与样式
- **任意元素**：片段库底部“任意元素”段提供 `div/section/p/h2/a/img/button/input/ul/li/span` 快捷键与“任意标签名”输入框，插入的是空节点，不走任何预设
- **样式面板按 CSS 原生设计**：8 组约 75 个常用属性（布局 / 尺寸 / 间距 / 排版 / 背景 / 边框 / 效果 / 定位），属性名与取值就是 CSS 写法；`select` 只用于取值集合封闭的属性（`display`、`position` 等）；取值统一过 `CSS.supports` 校验，非法值标红且不写入；不在 schema 里的属性可手动添加（限 schema 内属性与 `--自定义属性`）
- **样式落地**：`inlineStyle` 与意图声明合并进 `.wp-page .wp-n-<id>` 覆盖类，不写元素 `style` 属性，从而恒定保持“覆盖类 > utilities > 片段样式”；画布由 `#wp-overrides` 注入同一份文本，与导出的 `css/site.css` 字节一致
- **继承**：按纯 CSS 继承实现——本级不设值就不产生声明，子级自然继承；面板对可继承属性（字号、字重、行高、字距、颜色、对齐等）在未设值时显示“继承 &lt;计算值&gt;”，行尾 `↺` 一键清空回到继承
- **片段配色语义化**：内置 8 个片段 + 大部分基础组件不再写死 `bg-teal-50` / `text-slate-600`，改引一批语义类（`.wp-t-surface / -soft / -strong`、`.wp-t-card`、`.wp-t-ink / -muted / -dim`、`.wp-t-tint`、`.wp-t-accent`、`.wp-t-line`），背后的 `--wp-surface* / --wp-ink-muted / --wp-tint* / --wp-on-*` 全部用 `color-mix()` 从「底色 / 文字 / 主色」混出来，深浅两套各算一遍。效果是换主题方案、切深浅都不需要动模板：浅色下是“淡青 hero + 白卡 + 墨绿页脚”，深色下同一批节点整体翻成深底、卡片比底亮一档、页脚同色系更深一档，不再出现深底浅卡片的“半截”
- **主题色彩模式 + 16 套内置方案 + 页内明暗切换**：`SiteTheme.scheme` 支持 `light / dark / auto / switch`，深色只重定义三项（底色 / 文字 / 边框，`SiteTheme.dark`），语义色与排版深浅共用；`themeToCss` 产出顺序为 `:root` →（仅 auto）`@media (prefers-color-scheme: dark)` → `.light` → `.dark`。深色就是 Tailwind 的 class 策略（`darkMode:'class'`）：`.dark` 挂在 `<html>` 上，主题变量与 `dark:` 工具类（编译成 `:is(.dark *)`）一起翻。`switch` 模式下页面里放一个「明暗切换」组件（普通节点，`class="wp-theme-toggle"`，太阳 / 月亮靠 CSS 互斥），导出时 `<head>` 内联首屏脚本按「已存偏好 → 站点默认 → 系统偏好」决定类名（不闪），`js/theme.js` 负责点击切换 + `localStorage['wp-theme']` 记住选择；固定深色直接写 `<html class="dark">`，连脚本都不用跑。`THEME_PRESETS` 内置 16 套方案（青瓷 / 深海 / 靛蓝 / 森林 / 落日 / 玫瑰 / 咖啡 / 极简黑白 / 暖砂 / 北欧灰 / 紫罗兰 + 石墨黑 / 午夜紫 / 科技青 / 翡翠深色 + 昼夜双色），`applyPreset()` 一次写入配色与模式、**只换色不动字号字体圆角**，`matchPreset()` 按“配色 + 模式全等”点亮当前方案。检查器主题页签顶部是方案网格与四档模式分段控件（选「页内切换」会自动把按钮插进 header 行内），切模式 / 套方案都可撤销；`applyCanvasScheme()` 让画布用同一套 `.dark` / `.light` 类强制预览，画布上点按钮只切预览、不入撤销栈
- **站点主题（全局样式）**：`Project.theme` 把色彩（主色 / 辅色 / 强调 / 成功 / 警告 / 错误）、正文（背景、文字色、字号、行高、字体族）、H1–H6（颜色、字号、行高、字重）、按钮（背景、文字、圆角、字重）、链接（颜色、下划线）、边框（颜色、圆角）抽成公共配置；检查器页签变成「页面设置 / 站点主题 / 元素设置 / 插件页签」。全部取值落成 `--wp-*` 变量（`--wp-color-*`、`--wp-h1-size`、`--wp-btn-bg`…），生成的选择器一律 `:where(.wp-page)` 把特异性压到元素级——**节点类名与覆盖类永远压得住主题**，主题只改“没设过的默认值”，不破坏既有设计。主色改一处，按钮与链接自动跟随（两者默认引用 `var(--wp-color-primary)`）；基础组件的按钮 / 链接 / 输入框改用 `.wp-t-btn` / `.wp-t-link` / `.wp-t-field` 跟随主题，内置片段保持自带设计。改主题只换 `<style data-wp-base>` 的文本、不重建画布 DOM（输入不失焦），整份主题快照入撤销栈，导出与几何指纹共用 `buildBaseCss(theme)`；值逐个过滤（hex / rgb / hsl / 命名色 / 长度 / 字重 / 字体族），拦截 `<>{};`、`url(`、`expression`、`@import`
- **标签属性面板**：按标签给 HTML 原生属性（a 的 href/target/rel、img 的 alt/loading、video 的 controls/poster、input/textarea/select/button/form 等），布尔属性用勾选框；未列出的属性（`aria-*`、`data-*`）可在“其他属性”里改或删，也可自由添加（拒绝 `on*`、`style`、`class`）
- **文本内容**：元素只有一个文本子节点时，检查器直接给文本框改字（文本节点不占画布 DOM，无法直接点选）
- 图片节点现在也带 `data-wp-id`，可直接点选改尺寸、圆角、`object-fit` 等，不必绕到父容器
- **旧数据迁移**：加载工程或导入 `.wp.json` 时，历史“片段实例”会被原地展开成普通节点（含已放入 slot 的子节点），视觉不变但从此可编辑；同时修复早期实现丢掉的 `data-wp-nav` 占位，导航仍由 `Project.nav` 单一驱动
- 检查器结构：`样式 · CSS`（分组折叠，有设置的组带圆点）/ `标签属性` / `文本内容` / `快捷样式`（间距、圆角、配色 token，折叠保留）/ 图片 / 动效 / 更多
- 校验去重：`W-TW-UNDEFINED` 同一类名只报一次，导出抽屉不再被同一告警刷屏
- **生命周期与插件机制**（参考 GrapesJS，不引依赖）：显式阶段机 `created → init → beforeLoad → load → ready → destroyed`，只许前进、重复进入返回 false、销毁后再推进抛错；`lifecycle.on(stage, cb)` 若阶段已达成立即执行。插件契约 `{ id, name, requires?, optionalRequires?, defaults?, init(editor, options, context), hooks{beforeLoad/load/ready/destroy} }`，支持按 id 全局注册、依赖稳定拓扑排序（环依赖按声明顺序兜底）、依赖缺失记 `skipped`、`init` 抛错记 `failed` 但不影响其他插件、选项与 `defaults` 深合并。扩展点：`commands.register`（`run` 返回结果对象不抛错）、类型化事件总线（`editor:init/beforeLoad/load/ready/render/select/change/destroy/error/plugin-error`）、`onDestroy`、`notify`。配置驱动：`features`（粘贴建片段 / 另存为片段 / 导入 / 导出工程 / 几何指纹 / 导出站点）与 `storage.autoRestore` 一处开关即隐藏入口
- **插槽体系**（`core/slots.ts`）：五个内置插槽 `header`（顶栏）/ `inspector-tab`（检查器页签）/ `rail-group`（片段库分组）/ `float-bar`（悬浮工具条）/ `float-menu`（悬浮 `⋯` 菜单），`slot` 名是开放字符串，加新插槽不用改核心。一个插槽项可同时给 `render`（自定义 HTML）、`tab`（app 代画页签 + 内容体）、`button`（app 代画按钮并绑点击）、`mount`（拿到宿主自己绑事件，返回清理函数）、`update`（重绘后就地刷新，不重建结构）。每项包在 `display:contents` 的定位壳里，不影响父级排版；同 id 后注册者覆盖（并打告警），移除函数只删自版本；`mount` / `update` 抛错只影响该项。`SlotContext` 的 `selectedId / pageId / tab` 是 getter，挂载只快照一次，回调里永远读最新值。检查器页签行按数量自动等分；`editor.refreshSlot(slot)` 重绘某个插槽并触发 `update`，`load` 后顶栏会自动重绘一次（避免插件读到空工程时的初始数字一直不更新）
- **插件自带样式**：`editor.addStyles(id, css)` 注入 `<style data-wp-plugin-style="id">`，同 id 覆盖、`destroy()` 自动移除；只作用于编辑器外壳，不进导出产物
- **插件懒加载**：`plugins` 支持 `() => import('./plugins/x')`，返回 `{ default }` / `{ plugin }` / 命名空间任一带 `id` 的导出都能解包；loader 抛错或没返回插件记 `skipped` 且不中断其它插件。生产构建因此不带任何示例插件（`main.ts` 用 `import.meta.env.DEV` 切换）
- **插件激活快照**：每次激活把 `{ id, status, origin, at, durationMs, missing, reason, errorMessage }` 写进 `localStorage['webpager.plugins.history']`（保留最近 3 次，`pluginPersistence:false` 可关），`editor.getPluginHistory()` 可回看“上次为什么没生效”；`Error` 只存文案
- **可选依赖**：`optionalRequires` 只参与排序，缺失不跳过，而是记进 `record.missing.optional` 与 `init` 第三参 `context.missing.optional`；`requires` 仍是硬依赖
- **改动合并**：`editor:change` 由 `ChangeCoalescer` 做 trailing debounce（默认 60ms）+ `maxWaitMs`（默认 400ms）上限，拖拽连续改动只广播一次，payload 扩为 `{ label, labels[], patches, count }`；撤销与重做也广播（`label` 为 `撤销` / `重做`）；`exportSite()` 前自动 `flush`，`destroy()` 时 `cancel`
- **内置命令**：`element:insert` / `fragment:insert` / `node:select` / `node:delete` / `node:duplicate` / `inspector:tab` / `project:flush`，插件不必碰私有方法；同 id 重复注册打告警并保留先注册者（要替换传 `{ override: true }`）
- 示例插件 `plugins/stats.ts`（顶栏插槽 + `mount/update` 就地刷新 + `stats:report` 命令 + `editor:change` 计数 + 软依赖 notes + 自带样式）与 `plugins/notes.ts`（检查器「结构」页签 + 片段库「快捷结构」分组 + 悬浮 `⊞` 插入容器 + `⋯` 菜单统计），仅 dev 启用。设计说明见 `docs/impl/editor-lifecycle-and-plugins.md`
- **图标库插件** `plugins/icons/`（说明见 `docs/impl/icons.md`）：左栏「图标」面板，打开就列出集合（默认 `mdi`）的全部图标、输入框本地过滤、按屏补拉图形、点选插入；产物是 `<img assetId>`——图标字节进素材库（SHA-256 去重 + IndexedDB / 远端 OSS），导出内联真字节、离线可用；颜色在本地把 `currentColor` 换成选定色，尺寸写进节点 `width/height`；命令 `icons:open` / `icons:search` / `icons:insert`，`baseUrl` + `fetchImpl` 可换自建代理。demo 里 dev 才装

- **类名 token 编辑器**（设计 §2.3 逃生舱）：元素设置里新增「类名 · Tailwind」面板，可增删 token，支持变体前缀（`hover:` / `md:` / `dark:`）与任意值写法（`w-[calc(100%-2rem)]`）；空格 / 逗号 / 分号都能一次贴多个；非法 token（含引号、空白、`md:` 后面空）直接拒绝并给原因；同组冲突以后加的为准（`md:p-6` → `md:p-12` 自动替换并提示）；chip 按类型着色——Tailwind 可解析（白）、主题语义类 `wp-t-*` / `wp-f-*`（青）、运行时未识别（黄，`title` 说明不会生效）
- **净化计数真实化**：`sanitizeHtml` 新增注释与 `loading="lazy"` 统计；粘贴建片段时把脚本 / 标签 / 属性 / 样式 / 注释 / 按钮 / 懒加载的计数累计进 `project.sanitize`（只增不减），`report.json` 的 `strippedScripts` 等字段直接读它，不再是硬编码 0
- **外链图片导出前本地化**：`assets/localizeImages.ts` 收集 `http(s)` 的 `<img>`（含插槽内节点），导出前逐张 CORS 抓取、转 webp（长边 ≤1920）并写进 assets 字节，单个 12s 超时、单次上限 12 张；成功则节点写入 `assetId`（`origin:'url'` + `localized:true`），画布继续用远程 URL 预览、导出改用 `assets/<file>`；失败保留原 URL 并记 `project.externalSkips`，导出仍给 `W-EXT-SRC` 提醒。**限制**：只对允许跨域读取的图片有效（对方不发 `Access-Control-Allow-Origin` 时抓不到字节）

- **v2 可插拔内核**（参照 grapesjs 架构，不引依赖，说明见 `docs/impl/v2-architecture.md`）：①存储后端抽象 `StorageAdapter`（memory / local / remote）+ `withFallback` 降级 + `ProjectStore` 防抖编排；②插件状态随工程走（`storageKey/store/load/clear` → `project.plugins`，`applyState` 先清后载）；③有状态命令（`isActive/stop/toggle` + `defaultOptions` + `command:state` 事件）；④属性控件注册表（`registerStyleControl`，内置 text/number/select/color，字段 `type` 决定控件）；⑤粘贴解析管线（`pre/doc/post` 三段可插，净化是默认 stage）；⑥画布 Spot 集合（同帧合并刷新，内置 `float-bar`）；⑦代码生成器注册表（导出追加文件，CSS/JS 体积按最终文件表统计）；⑧统一片段库 `LibraryItem`（基础组件 / 内置 / 自建 / 插件四来源一套模型）；⑨撤销分组与合并（`mergeKey` + 1200ms 窗口 + `silent`）；⑩Keymap 注册表（`mod` 展开、命令 id 作 handler、输入框自动跳过）；⑪图层名 / 锁定 / 可见（画布拦截点选、导出落 `hidden`）；⑫设备表断点（`registerDevice` 加档，导出媒体查询查表）；⑬Trait 描述表（`category` 分组 + `prop:'attr'|'field'`，可 `registerTraits('*', …)`）；⑭样式规则化（`Page.styles` 本页样式集 + `Project.globalStyles` 全局样式集，规则 = `{selector, decls}`，节点规则折进覆盖类、通用规则出 `css/pages/<id>.css`，撤销走 `op:'styles'` 快照，说明见 `docs/impl/style-rules.md`）；⑮i18n 全文案键化（`core/i18n.ts` 内核 + 内置 `zh-CN` / `en-US`，`locale` / `messages` 配置 + `editor.setLocale`，界面文案统一走 `t()`：命名空间键 + 「中文原文即键」两套并存，参数化模板如 `{count} 节点`，英文缺键回退原文且只有命名空间键缺配才告警，`?lang=en-US` 可看英文界面，说明见 `docs/impl/i18n.md`）

- **v1 收尾三项**（说明见 `docs/impl/restricted-mode.md`）：⑯Tailwind 运行时受限模式——启动探针实测 `p-4` 是否真生效（`runtimeProbe: 'auto'`，默认 `off`），失败即降级 `restricted`：顶栏常驻提示条、意图一律落覆盖类、类名 token 输入框禁用、粘贴入口置灰、含类名工程拒绝导入、导出前确认且不产出 `css/utilities.css`、`report.json` 记 `runtimeMode`；⑰粘贴「原有交互已失效」提示——自建片段记录被剥离的脚本 / 按钮数（`lostInteraction`），插入后节点带 `deinteracted` 标记，检查器给提示与轮播 / 移动端抽屉片段一键入口；⑱三条粘贴告警码落地——`W-INLINE-DROP`（颜色声明过不了 `CSS.supports`）、`W-BTN-HREF-DROP`（`data-href` 白名单失败）、`W-ALT-CONFLICT`（粘贴 alt 与资产 alt 不一致）、`W-SCRIPT`（Info 计数），统一进 `project.pasteWarnings` 并出现在校验抽屉与 `report.json`

- **设备管理器**（参考 GrapesJS `DeviceManager`，说明见 `docs/impl/device-manager.md`）：设备收敛成一张 `DeviceBreakpoint` 表（`id / label / width / height / media / range / builtin`）+ `DeviceManager`（`add / update / remove / byWidth / breakpoints / onChange`），顶栏尺寸档、画布 `max-width/min-height`、`data-wp-bp`、隐藏档勾选、导出媒体查询全部读它，不再写死 `375/768/1024/1280`；自定义设备只通过 `editor.Devices` / `editor.registerDevice` API 增删改，随 `Project.customDevices` 持久化，检查器里不再提供可视化配置面板

- **片段库分类**（参考 GrapesJS `BlockManager`，说明见 `docs/impl/block-manager.md`）：库条目统一成 `LibraryItem` 并按 `BlockCategory` 分组，分类头带三角折叠、默认展开状态可配，支持 `editor.addBlockCategory / registerLibraryItem({ category }) / setBlockCategoryOpen / getBlockCategories` 做多分类多片段注册，折叠状态随 `Project.libraryOpen` 持久化

- **左侧面板（Panels）**（参考 GrapesJS `Panels`，说明见 `docs/impl/panels.md`）：左栏是「图标条 + 单块内容区」，内置 `library`（片段库）/ `assets`（素材库）/ `elements`（任意元素）三块面板，同一时刻只显示一块，点图标切换（`editor.setActivePanel / getActivePanel`）；插件可用 `editor.addPanel`（支持 `icon`）新增自己的 tab，按钮支持 `command`（走命令注册表、自动高亮）、`onClick`、`render` 返回 HTML 或节点

- **组件类型（Components）**（参考 GrapesJS `Components.addType`，说明见 `docs/impl/components.md`）：在「万物皆节点」之上加一层薄标记——`ElementNode.componentType` 只记录类型 id，结构仍以节点树为准、仍整树重绘。`ComponentTypeRegistry` 支持 `marker`（属性名 + 可选值）与 `isComponent(node)` 两种识别、`defaults` 补默认属性、`parse` 规范化、`serialize` 控制导出写回的属性、`capabilities`（`draggable/copyable/removable/styleable/layerable`，缺省全开）、`onInsert/onRemove` 钩子；插件用 `editor.registerComponentType / unregisterComponentType / getComponentTypes / componentTypeOf` 注册与查询，注册后自动对全部页面重识别。能力已接三处：画布拖动、复制、删除；生命周期跟着 `commit()` 的 insert/remove 补丁广播 `editor:node-inserted` / `editor:node-removed`，撤销重做同样触发。内置只登记 `carousel` / `drawer` 两个带运行时行为的片段（按 `data-wp-carousel` / `data-wp-drawer` 认），基础组件与内置片段仍是普通节点

- **页面 API（Pages）**（参考 GrapesJS `Pages` / `Page`，说明见 `docs/impl/pages.md`）：`editor.Pages.add / duplicate / remove / update / select / get / getAll / getSelected / getMain / has / length`，返回 `PageHandle`（`id / title / path / description / root / styles / isSelected` + `get(field) / set(patch) / select() / remove() / toJSON()`）。页面增删改仍落在 `Project.pages` 上、整表快照进撤销栈；新增自动排标题与 `/page-N.html`，`duplicate` 整棵节点树换新 id、标题加“副本”、路径排到 `-copy`；路径统一补前导 `/` 并拒绝协议/空格/查询串，重名直接拒绝；切页清空选中节点并广播 `editor:page-selected`，另有 `editor:page-added / page-removed / page-updated`。顶栏页签与检查器页面设置也改走同一套入口，`新增页面` 的 3 页上限一并去掉

- **快捷键（Keymaps）**（参考 GrapesJS `Keymaps`，说明见 `docs/impl/keymaps.md`）：`editor.Keymaps`（与 `editor.keymaps` 同一实例）提供 `add / get / getAll / has / update / remove / removeAll`，`add(id, keys, handler)` 支持多组合（`'⌘+z, ctrl+z'`，`mod` 按平台展开、`⌘/⌃/⌥/⇧/esc` 等别名归一），handler 可直接写命令 id；输入框 / 文本域 / `contenteditable` 内默认不触发，`{ force: true }` 可突破；同 id 重注册替换、不同 id 抢同一组合后注册者优先并在控制台告警；命中统一 `preventDefault`（`{ prevent: false }` 可放行）。内置五个绑定：撤销、重做、删除节点、复制节点、Esc 清空选中

- **素材库（Assets）**（参考 GrapesJS `Assets`，说明见 `docs/impl/assets.md`）：左栏独立一块「素材库」面板（`assets` tab，与片段库平级切换），上传入口支持多选（png / jpeg / webp / svg，位图统一转 webp、长边 ≤1920），网格缩略图按 `createdAt` 倒序；点缩略图（或 Enter / 空格）把资产插成带 `assetId` 的 `<img>` 节点（选容器则插到内部，选图片则直接替换该图）；选中图片时工具条菜单与检视器出现「更换图片」弹窗（上传新图或复用素材），通用节点不再提供「插入图片」。`editor.Assets` 提供 `length / storage / add / addUrl / hydrate / register / get / has / list / src / usage / update / remove / insert`；`remove` 在资产仍被节点引用时拒绝删除并提示引用数，未引用时删掉并回收字节与 object URL。**字节默认落 IndexedDB**（库 `webpager-assets`，刷新不丢，启动由 `hydrate()` 回填），入库按 **SHA-256 内容指纹去重**（同一张图反复上传只占一份）；配 `assets.remote` 后本地上传改走图床 / OSS，只记 `sourceUrl` 不存字节。素材库也能直接「加入」远端链接（只存地址）。检视器「图片」段可以在**素材**与**手填链接**之间切换，选中图片时工具条与检视器仍提供「更换图片」弹窗。编辑态画布与缩略图通过 `resolveAssetSrc` 读 object URL 预览，导出仍走 `assets/<文件名>`（导出前先 `hydrate`，保证 zip 里是真字节）

- **公开 API 层（A → B → C）**（说明见 `docs/impl/editor-api.md`）：A 组是数据底座——`editor.Project`（`getData / toJSON / fromJSON / load / exportFile / download`，校验与 UI 导入同一套）、`editor.Undo`（`getState / undo / redo / clear / onChange`）、`editor.Nodes`（`getAll / get / children / parent / insert / add / update / remove / move / clone`）；B 组是编辑体验——`editor.Selection`、`editor.Assets`、`editor.Canvas`（取画布 / 切设备 / 量尺寸 / refresh）、`editor.Modal`（通用弹窗，支持 actions 与 Esc / 背景关闭）、`editor.Theme`（按路径读写 + 预设）、`editor.Styles`（页面 / 全局样式集，选择器与属性白名单校验）、`editor.Traits`（字段注册 + 节点属性读写）；C 组是运行与诊断——`editor.Commands`（绑好 editor 的命令门面）、`editor.Blocks`（片段分类查询）、`editor.Devices`（自定义设备 + 当前预览档）、`editor.getState()`、`editor.setComponentCapabilities()`。全部写操作仍走原有 `commit` / `commitTheme` / `commitStyles`，撤销、change 事件与组件生命周期钩子照旧生效

尚未实现 / 已知限制：

- **撤销覆盖全部属性编辑**：`commit()` 会给缺 `before` 的 `replace` patch 自动补当前节点快照，因此样式面板、标签属性、断点隐藏、类名增删这类“只给 after”的改动也能撤销
- 样式面板只能表达“无修饰符”的声明：`hover:`、`md:`、`focus-visible:` 这类变体仍只能写在类名里（面板不提供伪类/媒体查询入口）；需要时可在“其他属性”之外用类名 token 编辑器补，或直接改工程 JSON
- 已展开的节点是普通节点，不再与片段模板联动——片段升级不会回写到已插入的内容；反向的“选中节点树另存为自建片段”已可用，但存下来的是**快照**：不抽参数（文本是死的）、不带插槽，原片段若将来有 `styleCss` 也不会随快照带过去
- 另存片段里的图片引用保留为 `assets/<file>`；同一工程内导出正常（导出会全量打包 `assets/`），跨工程导入该片段则图片可能缺失
- `report.json` 的净化计数只统计「粘贴 HTML 建片段」时进去的内容；直接在工程 JSON 里塞脏数据不会计数
- 外链图本地化受 CORS 限制：对方不放行时抓不到字节，导出仍是远程 URL + `W-EXT-SRC`；抓取是串行的，图多时导出会明显变慢
- 自建片段不支持带 `<slot>`（粘贴进来的 slot 标签会被净化剥离），只能靠 `{{param.x}}` 参数
- 自建片段存在浏览器 localStorage，换机器不随 `.wp.json` 工程迁移；工程里引用了本机没有的自建片段会报 `E-FRAG-MISSING`
- 插槽项的内容 HTML 只在 `addSlot` / 宿主重绘时生成一次，依赖实时状态的插件要自己在 `mount` 里维护（`update` 只在宿主 `refreshSlot` 时被调）
- 插件同 id 冲突（插槽后者覆盖、命令默认不覆盖）暂无统一告警；插件清单仍是代码里的数组，没有外置 `plugins.json`
- 站点主题只作用于“没有类名覆盖的元素”。新插入的片段已改成语义类（`.wp-t-surface` / `.wp-t-card` / `.wp-t-ink-muted` / `.wp-t-tint` / `.wp-t-surface-strong` 等，见 `docs/impl/site-theme.md` §3.1），会跟着主题与深浅一起翻；但**本轮之前**插进页面的片段已经展开成带 `bg-teal-50` / `text-teal-900` 的普通节点，不会反转，画布上仍会出现深底与浅色卡片并存——把旧片段删掉重插即可。深色只有底色 / 文字 / 边框三项（语义层由它们派生），主色强调色深浅共用
- `dark:` 工具类只在祖先链上有 `.dark` 时生效（class 策略的代价）：`auto` 模式靠首屏脚本补类，禁用 JS 时 `dark:` 不生效（主题变量本身仍按媒体查询切换）；页内切换按钮在画布上只切预览，不产生撤销记录
- 主题的 H1–H6 颜色留空才继承正文色；一旦给某一级设了颜色，它就不再跟正文走
