# 素材库（Assets）

图片素材的登记、预览与插入。实现参考 GrapesJS 的 `editor.Assets`，但只取本项目需要的部分：资产元数据仍在 `Project.assets` 里（可随工程 JSON 存取），图片字节放内存，不进工程 JSON。

## 与 GrapesJS Assets 的对照

| GrapesJS | 本项目 | 说明 |
| --- | --- | --- |
| `Assets.add(asset)` | `editor.Assets.add(imported)` / `register(meta, blob)` | `add` 接 `importAsset` 的 `{ meta, blob }`；`register` 直接登记 `AssetMeta`，插件 / 导入管线用 |
| `Assets.get(id)` / `getAll()` | `get(id)` / `list()` / `length` | `list()` 按 `createdAt` 倒序，新的在前 |
| `Assets.remove(asset)` | `remove(id)` | 仍被节点引用时返回 `false`，不删（避免画布上图片变空白） |
| `Assets.addType` | 未实现 | 只有图片一种资产，暂无多类型需求 |
| `Assets.getAll` 后渲染资产管理器 | 左栏「素材库」面板 + `PanelManager` | 面板 id `assets`，`order: 5`，位于片段库与任意元素之间 |
| asset 自带 `src` | `src(id)` | 有内存字节时返回 object URL，否则退回 `sourceUrl` |
| 资产管理器上传按钮 | `<input id="wp-file-asset" multiple>` | 多选、png/jpeg/webp/svg；位图经 `importBitmapFile` 转 webp |

## API

| 成员 | 签名 | 说明 |
| --- | --- | --- |
| `length` | `number` | 资产数量 |
| `storage` | `'idb' \| 'memory' \| string` | 字节后端标识（调试 / 状态栏用） |
| `add` | `(imported: ImportedAsset) => Promise<{ asset, deduped, url }>` | 接 `importBitmapFile` / `importSvgFile` / `importDataUri`；按内容哈希去重，命中返回已有那条并置 `deduped: true` |
| `addUrl` | `(url: string, opts?) => Promise<{ asset, deduped, url }>` | 远端链接入库，只存地址；同地址重复添加按 `sourceUrl` 去重 |
| `hydrate` | `() => Promise<number>` | 从 IndexedDB 回填字节（启动 / 导入工程后调；重复调用只跑一次） |
| `register` | `(meta: AssetMeta, blob?: Blob \| null) => AssetMeta` | 登记元数据（补 `createdAt`），可选带字节；写入走宿主 `commit`（撤销 + 持久化 + 重绘） |
| `setBytes` | `(id, bytes: Uint8Array) => void` | 已拿到字节的场景（如外链本地化）直接注入 |
| `get` / `has` | `(id) => AssetMeta \| null` / `boolean` | 查询 |
| `list` | `() => AssetMeta[]` | `createdAt` 倒序 |
| `src` | `(id) => string` | 预览地址：字节 → object URL；无字节 → `sourceUrl`；都没有 → 空串 |
| `usage` | `(id) => { count, nodeIds }` | 跨全部页面（含插槽）统计引用节点，`nodeIds` 截断前 20 |
| `update` | `(id, { alt?, altStatus?, fileName? }) => boolean` | 改备注 / 文件名；改 `alt` 自动把 `altStatus` 置 `confirmed` |
| `remove` | `(id) => boolean` | 被引用拒绝；成功后删元数据并回收字节 / object URL |
| `insert` | `(id) => boolean` | 插成 `<img>` 节点（带 `assetId`、`classList: ['w-full','object-cover']`）；**当前选中图片节点时改为替换它** |
| `bindPreview` | `(resolver) => void` | 宿主注入 object URL 缓存实现（默认空串） |

## 字节与 object URL 生命周期

- 元数据在 `Project.assets`（跟着工程 JSON 走）；**字节在 `AssetRepository`**，默认落 IndexedDB（库名 `webpager-assets`，`blobs` + `hashes` 两套 store）。刷新页面后由 `Assets.hydrate()` 回填，画布与缩略图不会再空白。
- 去重看**内容**：入库时先算 SHA-256（非安全上下文退回 FNV-1a 并加 `fnv1a:` 前缀），命中已有指纹就复用那条记录，一个字节都不多写。`hashes` store 提供跨会话的 `hash → id` 索引。
- `EditorApp.assetUrls: Map<id, string>` 缓存每一份 object URL，画布 `<img>` 与素材库缩略图共用；`remove()` → `dropBytes()` 与 `destroy()` 都会 `revokeObjectURL`，避免泄漏。
- 画布预览走 `RenderContext.resolveAssetSrc`：**仅编辑态**生效（`mode !== 'export'`）；导出仍写 `assets/<fileName>`，保持产物路径稳定。导出前会 `await Assets.hydrate()`，保证 zip 里是落过盘的真字节。

## 三种图片来源

| 来源 | `origin` | 字节 | 预览 | 导出 |
| --- | --- | --- | --- | --- |
| 本地上传 | `local` | IndexedDB | object URL | `assets/<fileName>` |
| 远端链接（素材库「加入」） | `url` | 无（只存地址） | `sourceUrl` | 直接引用该地址 |
| 外链本地化 | `url` + `localized: true` | IndexedDB | `sourceUrl` | `assets/<fileName>` |

远端存储（OSS / S3 / 自家上传接口）实现一个 `upload(blob, ctx) => { url }` 即可：配了之后本地上传改走图床，`AssetMeta` 拿到 `sourceUrl` 且 `origin: 'url'`，字节不再本地落盘（只留 `hash → id` 索引）。现成的 HTTP 实现：

```ts
createEditor('#app', {
  assets: { remote: httpAssetStorage({ url: '/api/upload', headers: () => ({ Authorization: token }) }) }
});
```

配置项（`EditorAssetOptions`）：`persist`（默认 `true`，`false` = 退回内存）、`dbName`、`remote`。远端上传失败不阻断入库：退回本地存储 + toast 带原因。

## img 的两种来源：选素材 / 手填链接

检视器「图片」段（`ui/inspector-sections/image.ts`）负责切换，规则只有两条：

- 手填链接 → 清 `assetId`、`src` 落 `attrs.src`，alt 继承素材的值后写进 `attrs.alt`；
- 从素材库选图 → 换成带 `assetId` 的节点，`attrs.src` 一并清空。

手填模式下 alt 存 `attrs.alt`，标装饰性写 `alt=""` + `role="presentation"`；素材模式下 alt 仍是 `AssetMeta.alt` / `altStatus`（`E-ALT` 只认被引用的素材）。

## 面板交互

- 面板头：`素材库` + 数量 chip；`＋ 上传图片` 按钮触发 `#wp-file-asset` 多选；下面一行是链接入库（`#wp-asset-url` + `加入`，回车也行），校验失败时原因写在输入框下方并标 `aria-invalid`。
- 瓦片：缩略图（`img`，无地址时占位）、文件名、`宽×高 · KB / 外链 · N 处引用`、悬停出现的 `×` 删除按钮。
- 点击瓦片 / Enter / 空格 → `Assets.insert(id)`；选中图片时直接替换这张图，不再嵌套插入；`×` → `removeAsset(id)`：有引用时 toast「还有 N 处引用，先删掉这些图片节点」并取消。
- 上传不自动插节点（只入库），插入由用户点缩略图决定；逐个文件导入，失败逐个 toast。

## 图片更换（只对图片元素开放）

- 通用节点工具条「⋯」菜单**不再有**「插入图片」；只有选中 `<img>`，或选中子树里恰好只有一张图的图片块（如 `figure`）时，才出现「更换图片」。
- 入口有三处：工具条菜单「更换图片」、检视器「更多」里的「更换图片」、在素材库点缩略图（选中图片时即替换）。
- 弹窗 `更换图片`：`上传新图片`（复用 `#wp-file-image`，导入后直接替换）＋ 素材库缩略图网格（点一张即替换）＋「打开素材库」。
- 替换只改节点 `assetId` 与 `alt`，保留类名、布局和内联样式；`src` 置空由 `assetId` 解析。替换走 `updateNode → commit`，可撤销。
- 插入普通图片统一走素材库：选中的是容器就在容器内部插入 `<img>`，选中的是图片则替换当前图。

## 测试

`tests/assets.test.ts`：`register` 补 `createdAt` 与倒序、`src` 两种来源、`remove` 引用保护与字节回收、`update` 的 `altStatus` 联动；集成侧验面板注册与渲染、`insert` 产生带 `assetId` 的 `img`、被引用素材删不掉。

`tests/asset-repository.test.ts`：指纹稳定性、同一份字节二次入库命中去重且只写一次后端、`hydrate` 回填、远端上传成功不落本地字节、远端失败退回本地并带回原因、`remove` 连索引一起清。

`tests/asset-url.test.ts`：`http(s)` 白名单（挡 `javascript:` / `file:`）、文件名与 mime 推导（带 query 的 CDN 地址）、`addUrl` 同地址去重、链接表单的点击 / 回车 / 错误回显。

`tests/image-source.test.ts`：素材模式改链接会清 `assetId` 并继承 alt、手填模式 alt 落 `attrs.alt`、装饰性补 `role="presentation"`、同一字节上传两次只留一条。

`tests/e2e/assets.spec.ts`（真浏览器）：上传后画布出图 → **刷新后素材与图片都还在**、同一字节不同文件名只留一条、链接入库标「外链」。

`tests/image-replace.test.ts`：普通节点菜单无「插入图片 / 更换图片」、图片节点菜单与检视器出现「更换图片」、选中图片时素材点击为替换且节点数不变。
