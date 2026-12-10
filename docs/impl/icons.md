# 图标库（Iconify）

左栏一块「图标」面板：打开就列出集合里的图标，输入框本地过滤，点一下插入页面。参考 `grapesjs-icons` 的产品形态，实现走本项目自己的插件机制（`definePlugin` + 面板注册 + 素材库），不引第三方运行时。

## 两种取图模式

| 模式 | 数据来源 | 输入框 |
| --- | --- | --- |
| **集合浏览**（默认 `mdi`） | `GET {base}/collection?prefix=mdi` 拉名字表（七千多个图标 + 六千多个别名，约 100KB），首屏再批量取 48 个图形 | **本地过滤**，边打边筛，不发搜索请求 |
| **全部集合**（集合下拉选「全部集合（搜索）」） | `GET {base}/search?query=&limit=` | 服务端搜索，输入即搜 |

浏览模式下「再显示 N 个」按屏补拉图形，不会一次把整个集合的字节拉下来。名字表在面板**第一次真正显示到左栏**时才请求，没打开过面板的宿主不会平白多一次请求。

## 为什么插的是原生 `<svg>`，而且不拆子节点

插入产物是**一个 `<svg>` 节点**，图形主体放在它的 `rawHtml` 里、`children` 保持 `null`（惰性子树）。
理由：

- 模型/画布/导出一律由 `renderNode` 从节点树渲染，节点树才是真源。内联 `<svg>` 就是普通元素，撤销、协作、
  导出、样式面板全都天然支持，不需要在「图片」这条路上再挂第二种表示；
- 不做格式转换（`svg → 字节 → 素材 → <img src>`）绕一圈，导出物里就是内联 SVG，离线可用；
- **`svg` 是最小可控单位**。把图形拆成 `path`/`circle` 子节点看着「更模型化」，但实际没人会去单独调图标里
  某一段 `path`，代价却是每插一个图标就多出几十个节点：图层树爆炸、命中检测变慢、协作同步按节点走也放大。
  所以 `toSvgBody()` 只做净化 + 去掉自带尺寸，然后把整段标记塞进 `rawHtml`。

配套两点：

- **颜色不默认给**。图标 body 里是 `currentColor`，默认不写任何颜色样式，跟着父级文字色走；想指定就选一个
  Tailwind 的 `text-*` 类（`colorClasses`），写进 `classList`。不写 `style="color:#111827"` 这种内联垃圾 CSS
  （它会盖掉主题、hover、dark 变体，导出物里也全是噪声）。
- **尺寸走节点属性**。`<svg>` 带 `width` / `height`（按图标原始宽高比换算，默认 24），导出前后都不跳版。
  要响应式就在样式面板加 `w-6 h-6` 之类覆盖。

粘贴与再导入：`sanitizeHtml` 放行 SVG 图形子树（`SVG_TAGS` / `SVG_ATTRS` 白名单），否则 `<svg>` 会被剥成空壳、
导出的 HTML 再导入会丢掉 `path`。SVG 子树里**不放行 `href` / `xlink:href`**，避免 `<use>` 拉外链；事件属性照旧剥掉。

## 装配

```ts
// 仓库内（demo / 单测）
import { iconsPlugin } from './editor/plugins/icons';
// 包用户（发布产物）
import { plugins } from '@demon1110/webpager/plugins';
const iconPlugin = plugins.icons;

mountEditor(host, project, {
  plugins: [iconPlugin],
  pluginsOpts: { icons: { defaultColorClass: 'text-indigo-500', defaultPrefix: 'lucide' } }
});
```

插件集合的子入口是 `src/lib/plugins.ts`（构建见 `vite.plugins.config.ts`，产物 `dist-lib/plugins.js`），
所有插件在 `src/editor/plugins/index.ts` 登记一次，对外只暴露这一份集合。

demo（`src/main.ts`）只在 `import.meta.env.DEV` 下懒加载，生产构建不带，保持「纯原生编辑器」。

## 选项

| 选项 | 缺省 | 说明 |
| --- | --- | --- |
| `label` | `'图标'` | 面板名 / 顶栏按钮文案（也是 i18n 覆盖点） |
| `icon` | 内置字形 | 插件图标（原始 SVG 字符串），**左栏 tab 与顶栏按钮共用**；空串按没给处理 |
| `order` | `8` | 左栏图标条顺序，排在「素材库」(5) 与「任意元素」(10) 之间 |
| `baseUrl` | `https://api.iconify.design` | 指向自建代理 / 缓存时改这里 |
| `fetchImpl` | 全局 `fetch` | 注入自定义 fetch（测试、带签名头的代理） |
| `limit` | `48` | 一屏显示多少个（也是「再显示」的步长） |
| `defaultPrefix` | `'mdi'` | 打开面板时浏览哪个集合 |
| `collections` | 内置 8 项 | 集合下拉（`{ id, label }`，`id: ''` 是「全部集合（搜索）」） |
| `sizes` | `[16, 20, 24, 32, 40]` | 尺寸下拉 |
| `defaultSize` | `24` | 默认尺寸 |
| `defaultColorClass` | `''` | 默认颜色类；`''` = 不设置，图标跟随父级文字色 |
| `colorClasses` | 内置 8 项 | 颜色下拉（`{ id, label }`，`id` 是 Tailwind `text-*` 类名，`''` 表示不设置） |
| `headerButton` | `true` | 顶栏是否加一个「图标」按钮（点开面板并聚焦搜索框） |
| `cache` | `'idb'` | 持久缓存后端：`idb` / `memory` / `off`（都不影响进程内缓存） |
| `dbName` | `'webpager-icons'` | IndexedDB 库名，改名等于让老缓存整体失效一次 |
| `ttl` | `{ collections: 7, icons: 30, search: 1 }` | 各区域过期天数，过期也先用旧值再刷新 |
| `store` | — | 直接注入 `IconCacheStore`（自建远程缓存 / 测试） |

## 命令

| 命令 | 参数 | 返回 |
| --- | --- | --- |
| `icons:open` | — | 切到图标面板并聚焦搜索框 |
| `icons:search` | `{ query, prefix?, limit? }` | `Promise<{ ids, total, prefix }>` |
| `icons:insert` | `{ id, size?, color? }` | `Promise<nodeId \| null>` |

异步命令注意：`editor.runCommand()` 只同步包一层 try/catch，`result` 本身是 Promise，要再 `await` 一次
（`icons:insert` 内部已把异常兜成 `notify` + `null`，不会变成未捕获的 rejection）。

## 插入位置

两种方式：

- **点一下**（或双击 / 回车）→ 按当前选中节点决定：
  - 选中的是普通元素 → 插成它的**子节点**（例如选中 `<button>` 插箭头图标）；
  - 选中的是 `<img>` / `<input>` / `<svg>` 这类装不下东西的，或没选中 → 落到页面根。
- **拖到画布**（按住瓦片移动超过 4px 就进入拖拽）→ 落在插入线指示的位置。拖拽复用画布的落点算法
  （插入线、中心带=放进容器、边缘带=插到兄弟之间、自动滚动、Esc / 失焦取消），插件只通过
  `editor.startDrag({ kind: 'custom', onDrop })` 声明「放下之后写什么」，不自己造一套。
  拖完不会再被 click 补插一个（同一个手势里移动超过阈值就只算拖）。

插入后自动选中新节点，画布上即可右键调整或继续加类名。

## 网络与失败

- 名字表 `GET {base}/collection?prefix=mdi`（浏览模式，每个集合只拉一次）；
- 服务端搜索 `GET {base}/search?query=&limit=`（仅「全部集合」用）；
- 图标主体 `GET {base}/{prefix}.json?icons=a,b`，一次一屏（按集合分组，通常 1–3 个请求），
  **不带 color 参数**——图形里保持 `currentColor`，不烤颜色进字节。
- 响应按 URL 缓存（插件内 LRU，默认 200 条）；
- 名字表 / 图形主体 / 搜索结果三层持久缓存（见下节），刷新页面、关标签再打开都不用重拉；
- 超时 12s；失败在面板里给一句可读原因（`HTTP 503` / `请求超时` / `网络请求失败`），不抛到控制台。
- 别名图标（`arrow-left` 指向 `arrow-right`）沿 `parent` 链解析，最多 5 跳。

## 缓存：三层，越靠前越便宜

| 层 | 位置 | 生命周期 | 作用 |
| --- | --- | --- | --- |
| 1 | 客户端进程内 `Map` | 随插件实例 | 同一屏反复渲染、过滤、换色零成本 |
| 2 | `IconCacheStore`（默认 IndexedDB `webpager-icons`） | 跨刷新 / 跨标签（同一浏览器） | 名字表与看过的图形不再联网 |
| 3 | 网络 | — | 同一 URL 带并发合并，一屏多个调用方只发一次 |

三块数据分开存（`collections` / `icons` / `search` 三个 object store，out-of-line key）：

- **名字表**：`prefix → { names, total, ts }`。mdi 一万多条，一次拉下来能撑很久；
- **图形主体**：`id → { body, width, height, ts }`，**存原始 body（`currentColor` 未替换）**，
  颜色在读取时替换——所以换色**永不联网**，也不会为每个颜色存一份（此前按 `id@color` 缓存会随颜色数量膨胀）；
- **搜索结果**：`query|prefix|limit → { ids, total, ts }`，只在「全部集合」模式用。

过期策略是**先信旧的、后台不打扰**：过期后仍先返回旧值，同时发一次请求更新；请求失败就继续用旧值，
所以离线 / Iconify 挂了也能翻已经看过的集合。默认 TTL：名字表 7 天、图形主体 30 天、搜索 1 天
（`ttl: { collections: 7, icons: 30, search: 1 }`，单位天）。

IndexedDB 不可用（隐私模式 / jsdom / SSR）时 `idbIconCache()` 静默退回内存后端，宿主不需要分支；
某个区域读写失败会记住并降级到内存，缓存坏了只会多一次请求，不会让面板报错。

插件这边只声明「一个库、三个 store」和键值形状；事务收尾、连接复用、坏库降级都在框架层
`storage/idb.ts`（`openIdbDatabase` / `runIdbTransaction` / `idbKeyValueStore`），
不再自己写 `indexedDB.open`。

```ts
pluginsOpts: {
  icons: {
    cache: 'idb',           // 'idb'（默认）| 'memory' | 'off'
    dbName: 'webpager-icons', // 改名 = 让老缓存整体失效一次
    ttl: { icons: 60 }      // 只覆盖想改的那一项
  }
}
```

跨设备 / 多浏览器共享缓存要换成宿主自建后端：实现 `IconCacheStore`（4 个方法）并通过 `store` 注入即可，
插件不关心它是 IndexedDB、localStorage 还是远端 KV。

## 面板重绘不丢状态

左栏每次重绘都是 `#wp-frag-list` 的 `innerHTML` 重建（`ui/rail.ts` 的 `pending` 机制）。
`createIconPanel()` 只建一次 DOM，插件把同一个节点重新 append 回去——过滤词、结果网格、已加载到第几屏、
滚动位置自然保留，不需要额外做「状态回填」。测试里有一条专门验这个（切走再切回，过滤词仍是 `home`）。

## 测试

- `tests/icons.test.ts`：客户端名字表合并 / URL 拼接 / 顺序 / 别名 / 两层缓存 / 颜色替换 / 错误分类；
  持久层四条（换客户端零请求、存原始 body 换色不增条目、过期后用旧值兜底、同 URL 并发合并）；
  `toSvgBody` 两条（图形与几何属性保留、自带尺寸与脚本/事件洗掉）；
  插件端到端（面板默认浏览、本地过滤不发搜索请求、`再显示` 分页、命令、**原生 `<svg>` 落地**（子节点是 `path`、
  `viewBox` / `width` 对、颜色在内联 `color` 上、素材库不多记录）、插入位置、重绘保状态），所有网络打桩。
- `tests/e2e/icons.spec.ts`：真浏览器里 `page.route` 打桩 Iconify，验「开面板即出图标 → 过滤 → 点图标 → 画布出 svg」、
  **拖到容器中间落进该容器且只插一个**、「面板重绘保状态」，以及**刷新页面后从 IndexedDB 出图标、一个请求都不再发**
  （真 IndexedDB 只在真浏览器里验，不引 fake-indexeddb 这类测试依赖）。

## 已知边界

- 只做**图标**：多色品牌图标（`simple-icons`）能插，但颜色类对它们没意义（主体里没有 `currentColor`）。
- 不做收藏 / 最近使用（要跨会话保存就落到 `pluginsOpts` 或宿主自己的存储，插件不写工程文件）。
- 不做 SVG 的 `stroke` 粗细调节：图形整段在 `rawHtml` 里，要改就在导出的 HTML 上改。
- 颜色类**只影响之后插入的图标**；已插入的图标改它自己的 `text-*` 类或 `color` 即可。
- **不碰素材库**：点击和拖拽都只写 `<svg>` 节点，不产生 `assetId`、不写 IndexedDB 素材库。
  瓦片预览图也禁掉浏览器原生拖拽（`draggable=false` + `-webkit-user-drag:none`）：预览是 data URI，
  允许原生拖动就等于让浏览器把一串内联数据当「图片文件」拖出去。
- **图标可以和文字共处一个节点**：`<h1>标题<svg/></h1>` 这种节点里仍然只有一段文字，图标是内联原子。
  就地改字（`ui/inlineText.ts`）与检查器「文字」段都按这个口径判定（`soleTextChild` 允许 `svg` / `img` 旁挂），
  编辑期间图标被设成 `contenteditable="false"`，收尾按模型重画；`<br>` 仍不算原子（文本模型没有换行）。
  空心节点（`<h1>` 里只有图标、没有文字）没有文本子节点，`soleTextChild` 判不出来，但
  `canStartText` 放行：双击就地写字，提交时按 `textId` 为空串「新建文本子节点」，文字接在图标后面。
  检查器「文字」段同一套口径，空节点也给出输入框。
- 一个集合的名字表整份放内存（mdi 含别名约 1.3 万条字符串），过滤是纯数组 `includes`，不做索引；
  真要更大的集合（十万级）再加前缀索引。