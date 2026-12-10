# 变更日志

版本语义：破坏性改动能 / 不能用（`0.x` 阶段 `minor` 即破坏点）；新增能力 `minor`；修 bug `patch`。
稳定面只有 `@demon1110/webpager`、`@demon1110/webpager/collab`、`@demon1110/webpager/ai`、`@demon1110/webpager/plugins`、`@demon1110/webpager/react`、`@demon1110/webpager/vue`、`@demon1110/webpager/element`、
`@demon1110/webpager/locales/*`、`@demon1110/webpager/style.css` 八个入口的导出；`EditorApp` 的私有字段与 `src/editor/**` 的内部模块随时可动。

## [0.3.2] - 2026-12-10

### 修复

- **发版脚本不再认死标题**：`bump-version.mjs` 原先只认 `## [未发布]` 这一种写法，而仓库
  实际写的是 `## [Unreleased]`，于是发布流水线在 prepare 阶段直接报错退出。现在识别
  `[Unreleased]` / `[未发布]` / `[待发布]`、带不带方括号、带不带日期、`[0.3.2]` 与
  `v0.3.2` 都认；两段都不存在时不再硬失败，而是在顶部补一节占位标题提醒补写变更说明，
  想要原来的硬失败加 `--strict-changelog`。同时把「今天」固定按北京时间算（CI 在 UTC，
  凌晨发版原来会写成前一天），tag 撞号检查补上远端（浅克隆下本地没有 tag，等于没查）。

- **空节点也能双击直接写字**：此前就地改字只认「恰好一个文本子节点」，刚插进来的空
  `p` / `h1`–`h6` / `span` / `button` 双击只会弹一句「不是纯文字」。现在这类承文字的标签
  （含只有图标、没有文字的那种）双击直接进编辑态，提交时补建文本子节点；`textId` 传空串即
  「新建」。容器类（`div` / `section` / `ul` / `nav` …）仍然保持「拖内容到这里」的容器语义。
  检查器「文字」段同一个口径：空节点也给输入框，写进去就是这段元素的文字。
  编辑时若节点里只有图标这类内联原子，会先塞一个零宽空格当光标落点，提交前去掉，不进模型。

- **浮动工具条不再压住小元素**：工具条原本放不下时退回 `box.top + 4`，正好盖在元素身上，
  48×26 的空按钮被盖住就双击不到。现在优先放上方，放不下翻到下方，实在都放不下才夹进可视区；
  刚切出隐藏态量到高度为 0 时下一帧重算一次，避免用 0 高度错位。

### 新增

- **图层树抽成插件（`layersPlugin`），只存在于检查器「图层」页签**：此前图层树是左栏
  「页面」面板的一部分，跟页面列表绑在一起，宿主既关不掉也搬不走。现在整棵树归
  `src/editor/plugins/layers`：模板是纯函数（`tree.ts`）、排序算法复用 `ui/layerDrag.ts`、
  只通过新增的公开口写模型——`editor.moveNodeTo(nodeId, { parentPath, index, slot })`
  （与画布拖拽同一套下标语义，含「同父下移 −1」「落回原位不提交」）与
  `editor.canContain(nodeId)`（组件类型是否 `droppable`，页面根恒真）。页签排在「属性」之后，
  `needsSelection: false`（空选中也能从树里点着选），折叠状态归插件自己，不写工程。
  左栏 `pages` 面板只剩页面列表（`ui/pagesPanel.ts`），`app.ts` 里的 `layerCollapsed` /
  `layerPort` / `layerDrop` 一并删除。`@demon1110/webpager/plugins` 同步导出
  `layersPlugin` 与 `plugins.layers`；demo 的 `main.ts` 在生产构建也装它——它是图层唯一入口。

- **「任意元素」面板变成插件（`elementsPlugin`）**：这块面板此前写死在左栏视图里（`rail.ts` 的
  `ELEMENT_TAGS` + `elementsHtml()`，点击绑定在 `libraryRail.ts`，种子面板在 `panels.ts`），
  宿主既关不掉也换不掉。现在面板内容、点击/回车插入、标签名校验全在
  `src/editor/plugins/elements.ts`：插入走内置命令 `element:insert`（默认属性与撤销记录仍是那一份），
  另注册 `elements:insert` 命令；`tags` / `label` / `order` 可配，`onDestroy` 里自动 `removePanel`。
  `@demon1110/webpager/plugins` 同步导出 `elementsPlugin` 与 `plugins.elements`，宿主可按开关装配
  （`plugins: [flags.elements && plugins.elements].filter(Boolean)`）。demo 的 `main.ts` 在生产构建也装它
  （其余示例插件仍只在 dev）。左栏视图因此少两处硬编码分支：非「片段库 / 素材库」的面板一律走
  `customPaneHtml()`。

- **空容器占位**：插进来的元素是空节点，零高度既看不见也放不进东西。渲染层给能接收子节点的元素
  在编辑态加 `data-wp-drop`，画布 CSS 对 `[data-wp-drop]:empty` 给最小高度 + 虚线 + 一行「拖内容到这里」；
  有子节点后 `:empty` 自然失效，提示消失。纯编辑期装饰：不进模型、不进导出、不碰就地改字。

- **空元素也能在画布上点到、拖到**：占位此前只覆盖能收子节点的容器，`p` / `h1` / `a` / `span` /
  `img` / `button` 插进去仍是 0×0，画布上既选不中也拖不动。现在渲染层多挂一档 `data-wp-empty`
  （`input` / `textarea` / `select` / `video` 这类本来就有固有尺寸的除外），画布 CSS 给
  `[data-wp-empty]:empty` 一块 1.6em 高的可点区域；行内元素临时变 `inline-block` 并给最小宽度；
  空 `img`（`src` 为空）给 96×64 的灰底方块；空 `button` 给最小宽度。同样只作用于编辑态，
  有内容或已在样式面板定过行内 `height` 的都不插手。

- **图层树的排序工具**：选中「页面」里的某个节点后，行尾会出现上移 / 下移 / 拖拽把手。
  上移下移只动同级一档（到头不动，也不产生空提交）；把手可以把节点拖到**任意一行**，不受父子同级
  限制——行上 30% 是「插到它前面」、下 30% 是「插到它后面」（都跟随目标行的父级，可能换层），
  中间是「放进它里面」（目标必须能收子节点，片段有空 slot 先落 slot），指向自己的子孙时标红放不了。
  落点仍交给 `drop({kind:'node'})` 提交，撤销 / 协作 / 几何校验共用一条路。
  实现在 `ui/layerDrag.ts`（落点解析 + 指针绑定，可脱离 DOM 单测），面板只负责画按钮。

- **插件集合子入口 `@demon1110/webpager/plugins`**（44.6 KB / gzip 15.5 KB，不进主包）：此前插件只存在于
  仓库内部路径，宿主引发布出去的包时拿不到 `iconsPlugin` 之类，也就没法在初始化时动态挑选插件。现在
  一个入口给出全部插件——具名导出 `iconsPlugin` / `notesPlugin` / `statsPlugin` 加一张 `plugins` 表
  （键即插件 id，与 `pluginsOpts` 的 key 一致），宿主 `plugins: [plugins.icons]` 即可按需装配。
  新增插件统一在 `src/editor/plugins/index.ts` 登记，对外入口自动带上。`tsconfig.lib.json` 不再排除
  `src/editor/plugins`，插件类型声明随产物一起生成。

- **图标插件改插原生 `<svg>`**：不再走「`svg` 字节 → 素材库 → `<img assetId>`」这条格式转换，
  插入产物是**一个 `<svg>` 节点**，图形主体放进它的 `rawHtml`、`children` 保持 `null`。
  `svg` 就是最小可控单位：不把 `path`/`circle` 拆成节点（拆了图层树会爆炸、命中检测变慢，
  而单独调某一段 `path` 几乎没人用）。颜色**不默认给**：图形里留 `currentColor`、不写内联样式，
  跟随父级文字色；要指定就选一个内置的 Tailwind `text-*` 类写进 `classList`，不产垃圾 CSS。
- **图标支持拖到画布指定位置**：按住瓦片移动超过 4px 进入拖拽，复用画布落点算法（插入线 / 自动滚动 /
  Esc 取消）。为此新增 `EditorApp.startDrag(event, payload)` 扩展点与 `DragPayload.kind: 'custom'` +
  `onDrop(spot)`，插件只声明「放下之后写什么」，不自己造一套拖拽；拖完不会再被 click 补插一个。
  ghost 只显示图标名（不再把 `data:` 预览串当标记插进 DOM，拖起来不会看到一堆编码代码）。
- **sanitize 放行 SVG 图形子树**：`SVG_TAGS` / `SVG_ATTRS` 白名单（`path` / `circle` / `g` / `viewBox` /
  `d` / `stroke-width` …），粘贴或再导入时图标不会被剥成空壳；`href` / `xlink:href` 与事件属性仍挡掉。
- **框架层 IndexedDB 能力（`storage/idb.ts`）**：`openIdbDatabase`（按库名复用连接、
  `versionchange` 让路、`onblocked` 不排队）、`runIdbTransaction`（提交后才交出结果，
  失败返回 `{ ok: false, reason }` 而不是抛异常）、`idbKeyValueStore` / `memoryKeyValueStore`
  （单 store 键值存储，自带「坏库降级到内存」）。素材字节、工程快照、图标缓存三份重复的
  `indexedDB.open` + 事务收尾合并成这一处；图标插件只剩业务语义（存哪三块数据、键是什么）。
  不用第三方库。
- **素材字节持久化 + 内容去重**：图片字节从内存搬到 `AssetRepository`，默认落 IndexedDB（库
  `webpager-assets`，`blobs` + `hashes` 两套 store），启动与导入工程后 `Assets.hydrate()` 回填，
  **刷新页面素材和画布图片都不再消失**。入库先算 SHA-256，命中已有指纹就复用那条记录
  （非安全上下文退回 `fnv1a:` 前缀，强度一眼可辨），同一张图反复上传只占一份。
- **远端素材存储**：`assets.remote` 接一个 `upload(blob, ctx) => { url }`，就改走图床 / OSS，
  只写 `sourceUrl`、本地不存字节；自带 `httpAssetStorage({ url, headers, pick })` 覆盖「给个接口地址就能用」。
  上传失败不阻断入库：退回本地存储并把原因说清楚。
- **链接素材**：素材库面板新增「粘贴图片链接 → 加入」，只存地址不下载字节（同地址重复添加按
  `sourceUrl` 去重）；瓦片标「外链」。
- **img 的两种来源**：检视器「图片」段可以在「从素材库选」与「手填链接」之间切换——填链接会清掉
  `assetId` 并把 alt 继承到 `attrs.alt`，选素材则清掉手填链接；手填链接的图也支持「标为装饰性」
  （`alt=""` + `role="presentation"`）。
- **画布内直接改字（所见即所得）**：双击画布上的文字就能就地编辑，所见即所得地敲，
  Enter / 失焦提交，Esc 放弃这次输入；整次编辑只记一条撤销。粘贴自动转纯文本，
  编辑期间点画布不会把文字重绘掉。能就地改的是「恰好一个文本子节点」的节点——
  夹着图标 / 图片（`svg` / `img` 这类内联原子）也算，图标在编辑期间是原子对象；
  含 `<br>` 或嵌套标签的（粘贴来的 Tailwind 标题就是这样）会提示去右侧「文字」面板，
  因为文本模型里一个文本节点就是一个字符串，没有换行这回事。
- 新增公开导出：`AssetRepository` / `memoryAssetRepository` / `idbBlobStore` / `memoryBlobStore` /
  `httpAssetStorage` / `contentHash` / `EditorAssetOptions`。
- **「类名 · Tailwind」输入框带补全**：敲前缀就列出候选（含中文说明），最多 10 条，↑↓ 选、
  Tab 收下整条并补空格、Enter 加入、Esc 关掉；`md:p-` 这种带变体的输入，候选会带上同样的前缀，
  选中类名不会重复提示。候选不是手写清单——从 `EXACT` / 刻度表 / 色板 / 变体表拼出来，
  出口再走一遍 `ruleForClass`，所以"提示里有的类运行时吐不出规则"这种漂移不会发生。
  任意值写法（`w-[calc(100%-2rem)]`）不参与补全，避免把括号里的冒号当变体拆。
- **图标库插件（左栏「图标」面板）**：打开面板就列出集合（默认 `mdi`）的全部图标——只拉名字表
  （`/collection`，七千多图标 + 别名），首屏再批量取 48 个图形，输入框是**本地过滤**（边打边筛，
  不发搜索请求），「再显示」按屏补拉；集合选「全部集合」时才退回服务端搜索。点选插入的产物是
  `<img assetId>`，图标字节进素材库（SHA-256 去重、IndexedDB / 远端 OSS），导出内联真字节、离线可用。
  颜色在本地把 `currentColor` 换成选定色（Iconify 的批量 JSON 端点不接受 `color` 参数，实测如此），
  尺寸写进节点 `width/height`。命令 `icons:open` / `icons:search` / `icons:insert`；`baseUrl` + `fetchImpl`
  可换自建代理，网络失败在面板里给可读原因、不抛控制台。demo 里 dev 才装，生产构建不带。
- **图标缓存落 IndexedDB（刷新不重拉）**：名字表 / 图形主体 / 搜索结果分三块存进 `webpager-icons`，
  过期策略是「先返回旧值再后台刷新」，过期后网络挂了继续用旧值，离线也能翻看过的集合。
  图形主体存**原始 body**、颜色读取时才替换，所以换色永不联网、也不会按颜色数量膨胀。
  同一 URL 的并发请求合并成一次。选项 `cache: 'idb' | 'memory' | 'off'`、`dbName`、`ttl`、`store`
  （自建远程缓存实现 4 个方法即可注入）。IndexedDB 不可用（隐私模式 / SSR）静默退回内存后端。

### 修复

- **插件传进来的 SVG 图标不显示（宽高 0）**：图标尺寸全靠 `.wp-icon` 这个类，而插件给的是
  裸 `<svg viewBox>`——没有类、又没有固有宽高，进了 flex/grid 按钮就被压成 0×0。新增
  `util/iconSvg.ts` 的 `ensureIconSvg()`：补 `wp-icon` 类（已有 class 就合并）、缺 `width/height`
  时补 `1em`（宿主没加载编辑器 CSS 也不塌）、纯填色图标打 `data-wp-fill` 免得被
  `.wp-icon` 的 `fill: none` 清空。插槽按钮、面板按钮、左栏 tab 三处统一走它。
  顺带修了面板按钮把图标 `escapeHtml` 掉、直接把 `<svg>` 当文字显示的老 bug。
- **`iconsPlugin` 的 `icon` 选项只作用在顶栏按钮**：左栏图标条的 tab 还写死内置字形，
  改完看着「一点没变」。现在一个 `icon` 同时管两处（本来就是同一个图标，没必要分两个选项），
  空串按「没给」处理、回落到内置字形，不再出现「传 `''` 按钮只剩文字」。
- **把一整段拖到页面最前 / 最后，结果塞进了相邻区块里面**：`edgeBand()` 把「边缘带」夹在 12–40px，
  一个 400–600px 高的区块只有贴近外沿 40px 才算「插到它前面 / 后面」，中间全都判成「放进容器」。
  拖到最后再往上拽，指针几乎不会落进那 40px，于是每次都被塞进第一个区块里（反过来同理）。
  现在边缘带按尺寸的 30% 算、下限 12px、上限 45%：大区块的上 / 下四分之一都算「插到它旁边」，
  中间仍留 10% 给「放进容器」。e2e 新增两条（拖到首块上四分之一 → 根第 0 位；拖到末块下四分之一 → 末位）。
- **设了 `position: fixed` 后导出报 `E-GEOMETRY`（一串几百上千 px 的偏差）**：几何指纹的测量文档只注入了
  `base` / `fragments` / `utilities` 三份 CSS，漏了页面级的覆盖类——「样式」面板写进 `inlineStyle`
  的 `position / padding / width` 在测量文档里整条不存在。于是画布按 `fixed` 脱离文档流、
  导出侧仍按 `static` 排版，后面每个节点都被顶偏（单条 fixed 实测最大 1212px、一次上百处）。
  测量文档现在按 `exportProject()` 的同一套口径生成 `buildOverrideCss(overrides, hiddens)` +
  全局 / 页面样式集的通用规则并注入，断点隐藏也跟着落成媒体查询。
- **自定义 HTML Body 里的脚本在导出时连弹好几次**：几何指纹的测量文档是整份导出文档的副本，
  而一次测量要按视口各开一个 iframe（默认 4 档），于是 `<script>alert(1)</script>` 被执行 4 次；
  脚本若改写 DOM，测量点还会错位，报出一堆假偏差。测量 iframe 现在带
  `sandbox="allow-same-origin"`：父窗口仍能读 `contentDocument` 量矩形，但脚本一律不跑。
  用户脚本只在导出的产物里生效。
- **设了 `position: fixed` 的元素飞出画布、贴到整个编辑器窗口的右上角**：fixed 的包含块默认是视口，
  而画布上没有任何 `transform` / `contain`，于是它在编辑页与产物里位置完全不同（编辑页根本没法所见即所得）。
  现在 `.wp-canvas` 带一个零位移的 `transform`，fixed 元素相对这页纸定位；顺带让画布成为层叠上下文，
  页面里再大的 `z-index` 也盖不住编辑器自己的 UI。浮层挂在 `.wp-portal` 上，不受影响。
  产物 HTML 里没有这一层，fixed 仍相对浏览器视口——「一页纸预览」与「真站点」的固有差别，已在
  `docs/impl/canvas-positioning.md` 说明。
- **标题里插了图标就再也不能改字**：就地改字（和右侧「文字」段）原来要求节点「恰好一个子节点且是文本」，
  往 `<h1>` 里插一个 `<svg>` 图标后这个判定直接失效，双击只弹「不是纯文字」。现在判定放宽为
  「恰好一个文本子节点 + 其余只能是内联原子（`svg` / `img`）」——文字仍然是一个字符串，图标只是挂在旁边的装饰。
  编辑期间这些原子子元素被设成 `contenteditable="false"`，光标进不去；Esc / 清空 / 没改字这几条收尾路径
  改为按模型重画（以前直接 `textContent = 原文`，会把图标一起从 DOM 里抹掉）。双击夹在文字里的图标
  现在等于在改旁边那段文字，图标单独躺着时双击则什么都不做（不再弹误导性提示）。
  换行 `<br>` 仍维持拒绝：文本模型里没有换行。
- **素材库里冒出内容为空的图片**：`Assets.add()` 以前对「零字节且没有外链地址」的输入照单全收，
  于是面板里留下一个永远画不出来的空瓦片，画布上留下一个破图标。现在这类输入直接报错不入库
  （`素材内容为空`），链接入口另外拒掉 `data:` 内联串——它没有地址可回源，只会把工程 JSON 撑大。
  图标瓦片的预览图同时禁掉浏览器原生拖拽（`draggable=false` + `-webkit-user-drag:none`），
  避免 data URI 被当作「图片文件」拖出面板。
- 导出的 zip 里图片变空文件：字节只在内存时，刷新后导出拿不到 `blobOfAsset`。现在导出前先
  `await Assets.hydrate()`。
- **导出又被几何指纹拦住（一片几百 px）**：测量 iframe 是 srcdoc，图片却还是 `assets/<文件名>`
  ——字节根本取不到，于是全是破图、`height:auto` 塌成 0，父级跟着缩；图越多偏差越大（实测单条 770px）。
  现在把 `resolveAssetSrc` 一起传进测量文档（本地上传的图给 object URL），并在读矩形前
  等图解码完、等字体就位、走两帧 rAF，量到的才是最终布局。
- **测量 iframe 的滚动条改了视口宽**：Windows 上 iframe 会给经典滚动条留十几 px，
  768 的 iframe 实际只有 753，`md:` 这类 `min-width: 768px` 媒体查询直接不生效，版面换一套。
  测量文档注入 `html{overflow:hidden}` 关掉滚动条，只读矩形不受裁切影响；iframe 高度改成
  `window.innerHeight`，让 `100vh` / `min-h-screen` 和画布用同一把尺子。
- `E-GEOMETRY` 与指纹抽屉的漂移项补上「画布 w×h / 导出 w×h」，一眼能分清是换列还是折行。
- **断点工具类被基础工具类压掉（粘贴第三方片段必踩）**：`generateUtilityCss` 以前把类名纯字母序排，
  `sm:text-4xl` 恰好排在 `text-3xl` 前面，两者特异性相同、后者赢，导出的 h1 停在 30px 而画布是 36px
  （画布靠 `[data-wp-bp]` 前缀特异性更高，所以看不出来）。现在按「基础 → sm → md → lg → xl → 2xl →
  max-* → dark → print → motion-*」排，带变体的永远在后，同层仍按类名，两次生成字节一致。
- **表单控件不继承字体**：preflight 只给 `body` 设了 font-family，导出的 `button` 回落成 Arial，
  文案宽度差 6px、父容器跟着窄。补 `button, input, select, textarea { font: inherit; color: inherit; letter-spacing: inherit }`。
- **粘贴图自带的 alt 被丢掉**：本地化外链图时只认素材库上的 alt，粘贴里写好的 `alt="hero"` 落成
  「待确认」，导出被 `E-ALT` 拦住。现在若引用该资产的 `img` 自带非空 `alt`，直接认下并标 `confirmed`，
  只在资产上已有另一句手写 alt 时报 `W-ALT-CONFLICT`。
- `W-TW-UNDEFINED` 误报第三方自定义类（`body-font` / `title-font`）：判据从「颜色 token 是否在调色板」
  改成「这个类有没有生成规则」，并跳过 `wp-` 编辑器命名空间；消息按「颜色调色板」与「没有生成规则」分开说。
- **几何指纹只在「宽度与档位一起切到」时才量**：查不到对应档位（旧代码、设备表宽度被改过）时以前照样
  用桌面排版去比移动端媒体查询，偏差必然等于列宽（`md:grid-cols-2` 在 768 下正好 384px），报出来全是假的。
  现在跳过这一档并在抽屉里说明原因；漂移行也补上「档 md / 档 未切」，一眼看出是没切档还是真错位。
- **指纹按设备表的档宽来量**（`FingerprintOptions.viewports`）：导出媒体阈值就是各档宽度
  （`@media (min-width: <档宽>px)`），写死的 375/768/1024/1280 一旦和档宽不一致（改过档宽、老工程存着旧表），
  量到的宽度就不在那一档区间里，画布按档排版、导出仍是上一档的排版。漂移行还会点出「导出缺规则
  md:grid-cols-3」——把「规则根本没生成」和「媒体查询没命中」分开，免得再猜。
- **测量 iframe 不再被滚动条偷走 15px**：`overflow:hidden` 在某些环境压不住系统滚动条，
  768 的视口实际只有 753，`min-width: 768px` 不命中，画布三列、导出单列，偏差正好一列。
  现在 iframe 带 `scrolling="no"`、注入 `scrollbar-width:none` 与 `::-webkit-scrollbar{display:none}`，
  并且以 `documentElement.clientWidth` 为准再补一次宽度（差多少补多少），媒体查询算的就是目标宽度。

## [0.3.1] - 2026-12-09

### 新增

- **画布拖拽重做**：`dnd/` 拆成四块——纯几何 `dropGeometry.ts`、状态机 `dragController.ts`、
  浮层 `dropOverlay.ts`、拖动起点 `dragSource.ts`。横排 `grid` / `flex` 现在能精确插到任意两列之间
  （旧实现按 `clientY` 比中线，横向布局下标恒为 0）；边缘带**由外向内**判断，「插到整段后面」
  不再被内容包裹层截住；浮层一次创建只改样式（旧版每次 `pointermove` 重建，闪烁且挂不住过渡）；
  `Esc` / 失焦 / `pointercancel` / 拖出画布都能中途退出，不再留幽灵；指针停在画布上下沿自动滚动。
  画布上**直接按即拖**（不再需要 Alt），拖的是按下点所在的整段，更细的节点走工具条把手。
  说明见 `docs/impl/drag-feedback.md`，决策见 `docs/arch/2026-12-09-drag-drop.md`。
- `locateNode(root, id)`（`model/project.ts`）：节点在父级里的「父 id + slot + 下标」，与 `pathOf` 互补。
- **AI 生成子入口 `@demon1110/webpager/ai`**（59.8 KB / gzip 19.6 KB，不进主包）：`generateHtml()` 把提示词变成
  可落地的 HTML——模型只产 HTML（限定本项目 Tailwind 子集），落地走和「粘贴 HTML」完全相同的安全通道
  （`ParsePipeline` 净化 → 单根校验），不让模型直接输出节点 JSON。含 `AiTransport` 契约（密钥只在宿主服务端）、
  SSE 读取（跨块拼接、`openai` / `anthropic` 两种方言）、提示词组装（标签白名单 + 从 `EXACT`/`scales` 生成的工具类清单 +
  项目摘要 + 选区截断）、失败回灌一次修复、`fragmentFromAiHtml()` 转可插入片段。失败一律走 `result.code`
  （`E-AI-EMPTY / TRANSPORT / TIMEOUT / ABORTED / MULTIROOT`），不抛异常。说明见 `docs/impl/ai-generation.md`，
  决策见 `docs/arch/2026-12-09-ai-generation.md`。

### 修复

- **几何指纹把导出永久拦死**：画布的工具类是按 `data-wp-bp` 档位生效的属性选择器，指纹以前只把宽度压到
  375/768/1024/1280，档位仍停在当前设备，于是 375px 下画布还是桌面三列、导出的 375px iframe 已叠成一列，
  偏差正好等于列宽（实测一片 374.8px），`E-GEOMETRY` 必然阻断。现在宽度与档位一起切（`breakpointOf`
  由设备表提供），量完都还原；测量范围也收进画布，不再扫整个文档。
- **导出被素材库里没用的图拦住**：`E-ALT` 以前遍历全部 assets，传几张备用图就再也导不出来。现在只算
  「真的被 `img` 节点引用」的素材，消息还带上文件名与处理位置（选中后在右侧检视器补 alt，或点「装饰性」）。
- `E-GEOMETRY` 的消息从「偏差超过 4px」改成「有 N 处、最大 Xpx（nodeId@viewport）」，不用先去翻报告。
- **同父下移少减 1**：`[A,B,C]` 把 A 拖到 B、C 之间会落成 `[B,C,A]`。`move` 补丁的
  `before.index` / `after.index` 口径固定为「就位后的真实下标」，换算放到 `app.drop()`，
  撤销因此对称；落回原位（`index` 或 `index + 1`）不再产生空提交。
- 拖拽源不再只有「Alt + 拖动」：Windows 上 Alt 会被系统菜单抢走，且没人会猜到这个组合。

### 新增（协作）

- **字符级文本合并（协作）**：文本节点不再整体 LWW，改成每个字符一个带 id 的节点（RGA，新文件
  `src/editor/collab/text.ts`）。两人在同一段落各敲各的字，两边的字都保留，不再整段互相覆盖。
  公开 JSON 模型不变（`{ kind: 'text', id, text }`），`schemaVersion` 仍是 1；本地仍只说「这段文字最终是什么」，
  内核按公共前后缀算最小 delta。顺手修掉一个隐患：改父节点类名这类祖先 patch 不会再把子树里
  文本节点的旧快照写回正文。
- **协作撤销**：撤销 / 重做现在会广播（`CrdtSync.broadcastHistoryEntry`），协作者能看到撤销；
  并逐条 patch 判断「我提交之后有没有别人改过这个节点」——有就跳过，不把别人的改动撤回去，
  跳过的条数用 toast 提示「已撤销，N 处因他人已修改而跳过」。
- **无障碍第二轮**：弹窗打开时把宿主祖先链上的兄弟节点逐个标 `inert`，读屏虚拟光标不再越到背景整页
  （只解开自己设过的那几个，外层弹窗与宿主动过的不动）；画布选中变化统一由 `src/editor/ui/announcer.ts` 的唯一活区播报
  「已选中 h2 · 第 2 层 · 「…」」，原先多个 polite 区域同时更新会念出交错的两句。
- **发版走 npm Trusted Publisher**：release 工作流用 OIDC 换取短期凭证，不再依赖长期 token 与 OTP。
- **冲突 UI（协作）**：两人在同一锚点同时插入节点时，画布给两端加橙色虚线框，右上角面板列出
  「{对方} 也在同一位置插入了内容」，三个按钮——保留我的 / 保留对方的 / 都留着。判定用插入瞬间的
  锚点四元组 `(parent, slot, lo, hi)` 而不是最终顺序键（顺序键两端常算出同一个，会漏判），默认 8 秒窗口。
  新增 `CollabConflict` / `ConflictTracker`（`@demon1110/webpager/collab`）。
- **在线状态与协同光标（presence）**：新增 `PresenceChannel`（心跳 3s / 超时 9s / 节流 120ms），
  编辑器新增 `attachPresence(channel)`，把选中节点当作光标位置上报，画布上用对方颜色的虚线框标出
  「谁在编辑哪一段」，面板里列出在线成员。presence 走独立旁路、不进 CRDT——每帧都变的信号塞进 lamport
  时钟会推高时钟并让撤销的冲突基线失效。
- **墓碑与字符回收（compact）**：`CollabDoc.compact(upto)` 回收「墓碑节点 + 其整棵子树」，
  `TextRegister.compact(upto)` 回收「已墓碑 + clock ≤ 水位线 + 不被活字 origin 链引用」的字符；
  `CrdtSync.compact()` 透传。长会话不再无限涨。
- **离线编辑 + 重连补发（outbox）**：新增 `collab/journal.ts`——`OutboxJournal` 把断线期间的 op 落
  localStorage（不可用则退化成内存），重连 `flush()` 按序补发；op 幂等所以「至少一次」安全。
  `CrdtSync` 新增 `setOnline()` / `pending` / `flush()`。
- **`attachCrdt` 现在自动画协作 UI**：冲突与在线状态会在 `renderCanvas()` 之后重挂类名，不再需要宿主自己画。
- **回收水线改成版本向量**：新增 `collab/watermark.ts`（`VersionVector` / `minVector` / `covers` /
  `WatermarkTracker`）。`CollabDoc.compact()` / `TextRegister.compact()` 现在接受 `{replica → clock}`，
  按 `(replica, clock)` 落在矩阵里判断，而不是比 `clock` 大小——标量 lamport 只能说明「我抬到多高」，
  说明不了「我见过谁的第几号」，拿它当水位线会删掉别人还没收到的字符。
  `CrdtSync` 新增 `ack` 消息（写满 `ackEvery` 条 op、`start()`、`setOnline(true)` 时自动上报）、
  `watermark()`、`compactSafe()`、`forgetPeer()`。连上但没上报的端以空向量登记，水线归零（不回收）；
  超时 15s 未上报的端自动剔除。服务端形态用同一个 `WatermarkTracker`：每连接 `report()`，广播 `watermark()`。

### 修复

- **发版 `npm publish` 把 tarball 当成包名**：`npm pack` 输出的是相对路径 `dist/x.tgz`，直接传给 `npm publish`
  会被解析成包名，找不到就回落到 git，报 `git@github.com: Permission denied (publickey)`（退出码 128）；
  `Pack` 步骤改为输出 `realpath` 后的绝对路径。
- **发版 `Pack` 步骤被 SIGPIPE 打断**：`tar -tzf | head -20` 里 `head` 读够就关管道，`tar` 写 stdout 失败退出 2，
  配上 `set -o pipefail` 整步判红；改成先把清单落盘再截行。
- **发版 `npm ci` 报 `EALLOWREMOTE`**：`package-lock.json` 里 148 条 `resolved` 是本机镜像 `registry.npmmirror.com`（`npm install` 时被写进去的），
  npm 12 起 `allow-remote` 默认 `none`，指向非当前 registry 的 tarball 一律拒取；改回官方地址，
  并加 `npm run check:lock`（已进 `verify`）防止镜像地址再被带进 lock。
- **React 适配器在 CI 偶发失败**：`tests/adapters.test.ts` 原来用固定 `tick(20)` 等编辑器挂上，CI 容器里 React 的 `useEffect`
  常慢于这个时长，div 已经渲染但没有 `.wp-app`，断言偶发为 false；改成 `until()` 轮询到条件成立（上限 3s），
  Vue 与 Custom Element 的同类固定等待一并替换。

## [0.3.0] - 2026-12-09

0.3.0 是小版本号，但按本项目口径（`0.x` 下 `minor` 即破坏点）含一处破坏：协作 API 搬到子入口。
同时补上发版前最后一环——`check:pack` 与 CI，让「装到别人项目里能用」这件事有自动证据。

### 破坏

- **协作 API 从主包移到 `@demon1110/webpager/collab`**：`CrdtSync` / `CollabDoc` / `ROOT` / `ordBetween` / `ordAt` /
  `compareSiblings` / `projectFromDoc` / `seedDocFromProject` / `fieldsOfNode` / `opsFromPatch` / `opsFromCommand`
  不再由 `@demon1110/webpager` 导出，改为 `import { … } from '@demon1110/webpager/collab'`。编辑器侧方法（`attachCrdt` / `applyRemoteProject`）不变。

### 新增

- **`@demon1110/webpager/collab` 子入口**：CRDT 内核从主入口移出（`src/lib/collab.ts` + `vite.collab.config.ts`，ES-only 自包含）。
  主包 566.9 → 550.6 KB（gzip -6.2 KB），`collab.js` 16.7 KB / gzip 6.2 KB 只在引它时下载。
  **破坏性**：`CrdtSync` / `CollabDoc` / `ordBetween` / `projectFromDoc` 等不再从 `@demon1110/webpager` 导出。
- **增量投影 `ProjectProjector`**：订阅 `CollabDoc` 变更，只重建脏路径，其余子树复用对象；
  800+ 节点改一个深层文本只重建 ≤6 个对象。`CollabDoc` 另新增 `subscribe()` 与 `childrenOf` 的子节点索引。
- **CSS 实测口径**：`npm run measure:css` = 静态体积（raw/gzip/brotli）+ 浏览器命中率（按 `@layer` 逐规则判命中），
  结果落 `docs/metrics/first-screen-css.json`。结论：零命中片 `pages`/`feedback`/`modal`/`drawer` 合计 gzip 约 6.9 KB，
  只读场景 `tokens+base+canvas+mode` 8.0 KB（-48.6%）。
- **协作 CRDT 内核**：`src/editor/collab/`（顺序键 + 字段级 LWW + 墓碑），零依赖、`Project` 形状不变。
  新导出 `CrdtSync` / `CollabDoc` / `ordBetween` / `projectFromDoc` 等；编辑器侧新增
  `attachCrdt()` 与 `applyRemoteProject()`。两端同时编辑不再「后到者覆盖」。
  顺序键随机插入 300 次仍严格递增；3 副本 × 60 次随机写 × 四种投递顺序收敛一致；两个真实编辑器并发实测一致。
- **CSS 分层 + 按需样式**：`editor.css`（3320 行）按功能区切成 12 个 `@layer` 分片，`editor.css` 退化为索引
  （一条层顺序语句 + 12 条 `@import`）。层顺序 = 拆分前的文档顺序，视觉零改动。
  新入口 `@demon1110/webpager/style/*.css`：`tokens` / `base` / `rail` / `modal` / `canvas` / `inspector` / `drawer` /
  `floatbar` / `style-panel` / `feedback` / `pages` / `mode`，只依赖 `tokens`，引入顺序无所谓。
- **分层守卫**：`scripts/check-layers.mjs`（已挂进 `build:lib`）校验层名 = 文件名、不许有层外游离规则、
  不许嵌套 layer、索引里不许有规则、`@import` 列表与 CANON 一一对应；`tests/css-layers.test.ts` 5 例锁住同样的事。
- **发版前最后一道闸 `check:pack`**：`scripts/check-pack.mjs` 解析 `exports` / `main` / `module` / `types` 的每个路径，
  逐条核对它是否真在 `npm pack --dry-run` 的文件清单里（`npm publish` 只看 `files`，不看 `exports` 指向是否存在）。
  已写进 `npm run verify`，另加 `.github/workflows/ci.yml`（Node 20 / 22 × `verify` + e2e）。
- **`opsFromCommand` 改用增量投影**：一条多 patch 命令以前每条 patch 后都整档重建，现在只在脏路径上重建，
  且投影器用完 `dispose()`（`CollabDoc.subscriberCount` 可断言不泄漏）。

### 修复

- 分层后编辑器自己注入的 preflight（无层规则）会反压所有分层规则，导致主按钮变透明、
  axe 报 `color-contrast 1.01`。改为只在注入路径包进 `wp.preflight` 层（`buildBaseCss()` 的输出不加层，
  免得导出产物被宿主的无层样式反压）。
- `CollabDoc.putNode` 的 `alive: true` 之前被丢掉，导致「删了又插回来」无法复活（单测抓到）。

### 注意

- **宿主有未分层的 CSS reset 时，现在会压过编辑器样式**（`@layer` 规范行为）。解法二选一：
  把 reset 放进 `@layer reset`，或用 `@layer wp.mode` 反压。详见 README「按需引入样式」。
- 协作的边界：`text` 是整体寄存器（不是字符级合并）、墓碑不回收、撤销只在本机、丢消息要靠
  `sync.requestState()` 全量对账。详见 `docs/arch/2026-12-08-collaboration.md`。

## [0.2.0] - 2026-12-08

带「可被别人集成」这件事收完的一版，也是第一次明确对外口径（Apache-2.0）。

### 新增

- **框架适配层**：`@demon1110/webpager/react`（`WebpagerEditor` + `useWebpager`）、`@demon1110/webpager/vue`（同构组件 + composable）、
  `@demon1110/webpager/element`（`<wp-editor>` Custom Element，`defineWebpagerElement()` 幂等注册）。`react` / `vue` 走可选 peerDependencies。
- **主题令牌层**：`--wp-*` 31 项令牌抽到 `styles/tokens.css`，配 `applyTheme / resetTheme / readTheme / tokensToCss / listTokens`。
- **schema 迁移器**：`migrateProject()` + 迁移链，高版本给 `E-SCHEMA-NEWER`、跳号给 `E-SCHEMA-GAP`（迁移表当前为空）。
- **协作同步接缝**：`SyncBridge` / `SyncTransport`（seq + vector + 回声丢弃 + 跳号检测），**不是 CRDT**。
- **画布增量更新**：`patchCanvas()` 按 `data-wp-id` 对账，只改一个属性不再整块重绘。
- **`isSupported()`**：无 DOM 环境下给出明确结论，`createEditor()` 检测失败时抛可读错误。
- **英文文案分包**：`@demon1110/webpager/locales/en`，主包只带 `zh-CN`。
- **无障碍**：图标条补 tablist 键盘导航（↑↓ ←→ Home End）；弹窗焦点陷阱 + 焦点归还；toast / drawer 语义。
- **axe 无障碍扫描**：`tests/e2e/a11y.spec.ts` 三态（编辑 / 只读 / 弹窗）跑 `wcag2a/2aa/21a/21aa`，三条误报进放行清单并写明理由。
- **测试**：Playwright 真浏览器 e2e 10 例；单测 59 文件 / 577 例；新增 public API 快照测试。

### 变更

- 运行模式：`readonly` / `preview` 现在有真实 UI 反馈（`data-wp-mode`、只读光标、角标、工具条收起）。
- 样式作用域：`editor.css` 只作用于 `.wp-app` / `.wp-portal`，宿主页面的复位移出 lib。
- 字体：默认字体栈改纯系统字体，构建不再依赖 Google Fonts。
- `Project.schemaVersion` 从字面量 `1` 放宽成 `number`（迁移器需要推进版本）。
- **主色 `--wp-primary` 由 `#0D9488` 调深到 `#0F766E`**（`--wp-primary-strong` → `#115E59`，`--wp-ring` 同步）：
  原色配白字只有 3.74:1，过不了 AA。宿主若已按旧色截图做视觉基线，需要重新对齐。
- 只读态不再用 `opacity` 压暗检查器控件（会连带压暗文字），改「去饱和 + 灰底」的哑光处理。
- 插槽按钮只有在「纯图标」时才写 `aria-label`；有可见文字时由内容充当可访问名。

### 修复

- 同页两个编辑器同时开弹窗时，Esc 会一起响应（改为只关栈顶）。
- 拖拽 ghost / 插入线挂 `document.body`，会漏到宿主层（改为实例自己的 `.wp-portal`）。
- `destroy()` 后宿主容器残留 `.wp-app` 与 `data-wp-mode` / `aria-readonly`。
- 两个实例同页时 `ModalManager` 会互删对方弹窗。
- **`aria-readonly` 挂在 `div.wp-app` 上是非法 ARIA（axe `aria-allowed-attr`）**：改为 `role=status` 活区播报模式切换，
  读屏仍能听到「已切换到只读模式：只能查看，不能修改」。
- **统计按钮 `aria-label="统计"` 与可见文字「统计 3·2改」不一致**（`label-content-name-mismatch`）：见上「插槽按钮」变更。
- **样式面板 `<select>` 无可访问名**（`select-name`）：补 `aria-label`（取字段 label）。
- **适配层共享 chunk 落在 `dist-lib/` 根目录**：改为 `dist-lib/adapters/shared-*.js`，与三个入口同目录。

## [0.1.0] - 2026-12-08

- 首个可集成版本：`createEditor()` 工厂 + 门面、`build:lib` 产出 ES / UMD / `.d.ts` / 独立 CSS、
  五种设计模式模块（工厂 / 装饰器 / 代理 / 迭代器 / 状态机）。