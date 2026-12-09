# 图标库（Iconify）

左栏一块「图标」面板：打开就列出集合里的图标，输入框本地过滤，点一下插入页面。参考 `grapesjs-icons` 的产品形态，实现走本项目自己的插件机制（`definePlugin` + 面板注册 + 素材库），不引第三方运行时。

## 两种取图模式

| 模式 | 数据来源 | 输入框 |
| --- | --- | --- |
| **集合浏览**（默认 `mdi`） | `GET {base}/collection?prefix=mdi` 拉名字表（七千多个图标 + 六千多个别名，约 100KB），首屏再批量取 48 个图形 | **本地过滤**，边打边筛，不发搜索请求 |
| **全部集合**（集合下拉选「全部集合（搜索）」） | `GET {base}/search?query=&limit=` | 服务端搜索，输入即搜 |

浏览模式下「再显示 N 个」按屏补拉图形，不会一次把整个集合的字节拉下来。名字表在面板**第一次真正显示到左栏**时才请求，没打开过面板的宿主不会平白多一次请求。

## 为什么是「图标 = 素材」

插入产物是 `<img assetId>`，图标字节进素材库：

- 导出时按素材内联真字节（`<img>` 直接带 `data:`），产物离线可用，不受 Iconify 下线 / 换域影响；
- 走素材库现成的 SHA-256 去重与 IndexedDB / 远端 OSS 存储，同一图标反复插只占一份字节；
- 不用给模型/渲染/导出加「内联 `<svg>` 子节点」这条高风险的第二种图片表示。

代价两条，都写清楚：

- 颜色**写进字节**。`currentColor` 在 `<img>` 里没有继承上下文，而 Iconify 的批量 JSON 端点**不接受**
  `color` 参数（实测仍回 `fill="currentColor"`，那个参数只对单图 `.svg` 有效），所以由我们落地前把
  `currentColor` 换成选定颜色。同图标不同颜色 = 素材库两条记录（去重只对「同色同尺寸」生效）；
  多色品牌图标（`simple-icons`）本身没有 `currentColor`，颜色选择器对它们没意义。
- 尺寸固定在节点属性 `width` / `height` 上（默认 24）。要响应式就在样式面板加 `w-6 h-6` 之类覆盖。

## 装配

```ts
import { iconsPlugin } from './editor/plugins/icons';

mountEditor(host, project, {
  plugins: [iconsPlugin],
  pluginsOpts: { icons: { defaultColor: '#0f766e', defaultPrefix: 'lucide' } }
});
```

demo（`src/main.ts`）只在 `import.meta.env.DEV` 下懒加载，生产构建不带，保持「纯原生编辑器」。

## 选项

| 选项 | 缺省 | 说明 |
| --- | --- | --- |
| `label` | `'图标'` | 面板名 / 顶栏按钮文案（也是 i18n 覆盖点） |
| `order` | `8` | 左栏图标条顺序，排在「素材库」(5) 与「任意元素」(10) 之间 |
| `baseUrl` | `https://api.iconify.design` | 指向自建代理 / 缓存时改这里 |
| `fetchImpl` | 全局 `fetch` | 注入自定义 fetch（测试、带签名头的代理） |
| `limit` | `48` | 一屏显示多少个（也是「再显示」的步长） |
| `defaultPrefix` | `'mdi'` | 打开面板时浏览哪个集合 |
| `collections` | 内置 8 项 | 集合下拉（`{ id, label }`，`id: ''` 是「全部集合（搜索）」） |
| `sizes` | `[16, 20, 24, 32, 40]` | 尺寸下拉 |
| `defaultSize` | `24` | 默认尺寸 |
| `defaultColor` | `#111827` | 默认颜色（跟随不了主题：见上面「颜色写进字节」） |
| `headerButton` | `true` | 顶栏是否加一个「图标」按钮（点开面板并聚焦搜索框） |

## 命令

| 命令 | 参数 | 返回 |
| --- | --- | --- |
| `icons:open` | — | 切到图标面板并聚焦搜索框 |
| `icons:search` | `{ query, prefix?, limit? }` | `Promise<{ ids, total, prefix }>` |
| `icons:insert` | `{ id, size?, color? }` | `Promise<nodeId \| null>` |

异步命令注意：`editor.runCommand()` 只同步包一层 try/catch，`result` 本身是 Promise，要再 `await` 一次
（`icons:insert` 内部已把异常兜成 `notify` + `null`，不会变成未捕获的 rejection）。

## 插入位置

按当前选中节点决定：

- 选中的是普通元素 → 插成它的**子节点**（例如选中 `<button>` 插箭头图标）；
- 选中的是 `<img>` / `<input>` / `<br>` 这类装不下东西的，或没选中 → 落到页面根。

插入后自动选中新节点，画布上即可右键调整或继续加类名。

## 网络与失败

- 名字表 `GET {base}/collection?prefix=mdi`（浏览模式，每个集合只拉一次）；
- 服务端搜索 `GET {base}/search?query=&limit=`（仅「全部集合」用）；
- 图标主体 `GET {base}/{prefix}.json?icons=a,b`，一次一屏（按集合分组，通常 1–3 个请求），
  **不带 color 参数**——颜色是本地替换 `currentColor`。
- 响应按 URL 缓存（插件内 LRU，默认 200 条）；主体再按 `id@color` 缓存一层，
  所以过滤、换色、切回集合都不重复请求。
- 超时 12s；失败在面板里给一句可读原因（`HTTP 503` / `请求超时` / `网络请求失败`），不抛到控制台。
- 别名图标（`arrow-left` 指向 `arrow-right`）沿 `parent` 链解析，最多 5 跳。

## 面板重绘不丢状态

左栏每次重绘都是 `#wp-frag-list` 的 `innerHTML` 重建（`ui/rail.ts` 的 `pending` 机制）。
`createIconPanel()` 只建一次 DOM，插件把同一个节点重新 append 回去——过滤词、结果网格、已加载到第几屏、
滚动位置自然保留，不需要额外做「状态回填」。测试里有一条专门验这个（切走再切回，过滤词仍是 `home`）。

## 测试

- `tests/icons.test.ts`：客户端名字表合并 / URL 拼接 / 顺序 / 别名 / 两层缓存 / 颜色替换 / 错误分类；
  插件端到端（面板默认浏览、本地过滤不发搜索请求、`再显示` 分页、命令、`<img assetId>` 落地、
  素材 alt 确认、插入位置、重绘保状态），所有网络打桩。
- `tests/e2e/icons.spec.ts`：真浏览器里 `page.route` 打桩 Iconify，验「开面板即出图标 → 过滤 → 点图标 → 画布出 img」。

## 已知边界

- 只做**图标**：多色品牌图标（`simple-icons`）能插，但颜色选择器对它们没意义（主体里没有 `currentColor`）。
- 不做收藏 / 最近使用（要跨会话保存就落到 `pluginsOpts` 或宿主自己的存储，插件不写工程文件）。
- 不做 SVG 的 `stroke` 粗细调节：那需要改写 `body`，与「字节即素材」的去重模型冲突。
- 一个集合的名字表整份放内存（mdi 含别名约 1.3 万条字符串），过滤是纯数组 `includes`，不做索引；
  真要更大的集合（十万级）再加前缀索引。