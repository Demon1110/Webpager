# 图标库（Iconify）

左栏一块「图标」面板：搜 Iconify → 预览 → 点一下插入页面。参考 `grapesjs-icons` 的产品形态，实现走本项目自己的插件机制（`definePlugin` + 面板注册 + 素材库），不引第三方运行时。

## 为什么是「图标 = 素材」

插入产物是 `<img assetId>`，图标字节进素材库：

- 导出时按素材内联真字节（`<img>` 直接带 `data:`），产物离线可用，不受 Iconify 下线 / 换域影响；
- 走素材库现成的 SHA-256 去重与 IndexedDB / 远端 OSS 存储，同一图标反复插只占一份字节；
- 不用给模型/渲染/导出加「内联 `<svg>` 子节点」这条高风险的第二种图片表示。

代价两条，都写清楚：

- 颜色**烤进字节**。`currentColor` 在 `<img>` 里没有继承上下文，所以按用户选的颜色由 Iconify 直接替换 `fill`。
  同图标不同颜色 = 素材库两条记录（去重只对「同色同尺寸」生效）。
- 尺寸固定在节点属性 `width` / `height` 上（默认 24）。要响应式就在样式面板加 `w-6 h-6` 之类覆盖。

## 装配

```ts
import { iconsPlugin } from './editor/plugins/icons';

mountEditor(host, project, {
  plugins: [iconsPlugin],
  pluginsOpts: { icons: { defaultColor: '#0f766e', limit: 64 } }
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
| `limit` | `48` | 一次搜索展示多少个 |
| `collections` | 内置 8 项 | 集合下拉（`{ id, label }`，`id: ''` 表示全部） |
| `sizes` | `[16, 20, 24, 32, 40]` | 尺寸下拉 |
| `defaultSize` | `24` | 默认尺寸 |
| `defaultColor` | `#111827` | 默认颜色（跟随不了主题：见上面「颜色烤进字节」） |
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

- 搜索 `GET {base}/search?query=&limit=&prefix=`，图标主体 `GET {base}/{prefix}.json?icons=a,b&color=%23rrggbb`；
  一次搜索通常 1–3 个请求（按集合分组），不是「每个图标一个请求」。
- 响应按 URL 缓存（插件内 LRU，默认 200 条），换颜色预览命中缓存时不再发请求。
- 超时 12s；失败在面板里给一句可读原因（`HTTP 503` / `请求超时` / `网络请求失败`），不抛到控制台。
- 别名图标（`arrow-left` 指向 `arrow-right`）沿 `parent` 链解析，最多 5 跳。

## 面板重绘不丢状态

左栏每次重绘都是 `#wp-frag-list` 的 `innerHTML` 重建（`ui/rail.ts` 的 `pending` 机制）。
`createIconPanel()` 只建一次 DOM，插件把同一个节点重新 append 回去——搜索词、结果网格、滚动位置自然保留，
不需要额外做「状态回填」。测试里有一条专门验这个（切走再切回，搜索框仍是 `home`）。

## 测试

- `tests/icons.test.ts`：客户端 URL 拼接 / 顺序 / 别名 / 缓存 / 错误分类；插件端到端（面板挂载、命令、
  `<img assetId>` 落地、素材 alt 确认、插入位置、重绘保状态），所有网络打桩。
- `tests/e2e/icons.spec.ts`：真浏览器里 `page.route` 打桩 Iconify，验「开面板 → 搜索 → 点图标 → 画布出 img」。

## 已知边界

- 只做**图标**：多色品牌图标（`simple-icons`）能插，但换颜色等于换图，颜色选择器对它们没意义。
- 不做收藏 / 最近使用（要跨会话保存就落到 `pluginsOpts` 或宿主自己的存储，插件不写工程文件）。
- 不做 SVG 的 `stroke` 粗细调节：那需要改写 `body`，与「字节即素材」的去重模型冲突。