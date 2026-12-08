# 文件体积拆分（P6）

报告第三节 P6 的两个"体积失衡"文件，外加一处顺带的 i18n 文案表。三个文件的共同点是**纯数据/纯常量堆出来的长度**，不是逻辑耦合——所以拆法只看"哪一坨该一起读"，不涉及依赖方向。

## 一、`i18n/en-ui.ts`：867 → 35 行

原文件的结构本身就是信号：

```
EN_UI {...}                      192 条
EN_UI_MORE {...}                 60 条
Object.assign(EN_UI_MORE, {...})   ← 之后又追加了 8 次
```

那 8 次 `Object.assign` 是历史上"加文案就往文件尾补一段"留下的。它们不只是长，还让**覆盖顺序**变得不可见：同名键谁赢取决于补丁块在文件里的先后，而这些块从来没排过序。

拆成 `i18n/en/` 下 7 个主题文件：

| 文件 | 内容 | 行数 |
| --- | --- | --- |
| `shell.ts` | 顶栏、页面栏、画布、快捷键、计数文案 | 271 |
| `css.ts` | CSS 字段与分组标签 | 60 |
| `messages.ts` | 导入 / 导出 / 校验的提示与报错 | 54 |
| `palette.ts` | 主题色彩名与深浅模式说明 | 40 |
| `elements.ts` | 元素 / 组件名与属性文案 | 325 |
| `inspector.ts` | 片段参数、插槽、导出与画布说明 | 67 |
| `misc.ts` | 节点路径、受限模式、设备管理器、片段库分类 | 58 |

`en-ui.ts` 只剩**一份显式的合并列表**，顺序就是原文件的顺序：

```ts
export const EN_UI = SHELL;
export const EN_UI_MORE = {};
Object.assign(EN_UI_MORE, SHELL_MORE, CSS_FIELDS_EN, MESSAGES_EN, PALETTE_EN, ELEMENTS_EN, INSPECTOR_EN, MISC_EN);
```

这样"谁覆盖谁"从"翻 800 行找最后一个同名键"变成"看这七行"。对外的 `EN_UI` / `EN_UI_MORE` 两个导出没变。

**等价性怎么确认的**：重构前用 `vite-node` 把两个对象 dump 成 `[key, value]` 有序数组存快照，重构后再 dump 一次逐键比对——767 条（192 + 575）键、值、数量全一致。这种"数据搬家"最怕的是漏一行或改个标点，跑测试抓不到（缺一条文案只是回退中文），所以宁可多这一步。校验脚本用完即删，没有留在仓库里。

## 二、`tailwind/runtime.ts`：1188 → 547 行

原来是"取值表 + 解析器 + 生成器"挤在一个文件：常量 640 行、逻辑 500 行。按"改的时候会不会一起改"切成三层：

| 文件 | 职责 | 行数 |
| --- | --- | --- |
| `tailwind/scales.ts` | 间距 / 比例 / 圆角 / 字号字重 / 行距字距 / 阴影 / 四边——纯刻度表 | 221 |
| `tailwind/exact.ts` | `EXACT`（整类名 → 声明，344 行）+ 尺寸族属性名 + 渐变方向 | 381 |
| `tailwind/variants.ts` | 响应式、状态、子元素、group、dark 选择器片段 | 62 |
| `tailwind/runtime.ts` | `lengthOf` / `resolveToken` / `selectorFor` / `ruleForClass` / `generateUtilityCss` / `createUtilityRuntime` | 547 |

拆完之后加类名的路径变清楚了：**能命中 `EXACT` 就别写解析分支，命中不了才去 `resolveToken` 加族解析**——原文件里这两条路隔着 700 行，看代码时容易以为只有一条。

`runtime.ts` 对外的导出（`ruleForClass` / `generateUtilityCss` / `createUtilityRuntime` 等）一个没动，`tailwind/parseUtilityClass.ts`、`validate/`、`render/`、`ui/` 的调用点都不用改。

**等价性确认**：`tsc` + 全量 455 例（含 `tests/tailwind-runtime.test.ts`）全绿；另外比对了两边的数据条目数——旧文件 698 条、新文件 698 条，一条没丢。

## 三、预算

`tests/architecture-rules.test.ts` 的 `LINE_BUDGET` 按实测重设：

```
editor/tailwind/runtime.ts   1189 → 548
editor/tailwind/exact.ts            + 382
editor/tailwind/scales.ts           + 222
editor/tailwind/variants.ts         + 63
editor/i18n/en-ui.ts          867 → 40
editor/i18n/en/elements.ts          + 330
editor/i18n/en/shell.ts             + 275
```

新增登记的都是拆分产物，阈值贴着实测；不登记的文件如果超 600 行，守门测试会直接失败。

## 四、还剩什么

`editor/styles/editor.css`（2572 行）和 `model/theme.ts`（709 行）没动：

- `editor.css` 是样式表，拆它要改成 `@import` 聚合或分文件注入，构建产物与加载顺序都要重新验证，风险与收益不成比例——它虽然长，但按注释分了段，导航成本比代码文件低。
- `theme.ts` 709 行里大半是主题预设的字面量，是"看一次就够"的数据，暂不动。

到此报告第三节的六个问题（P1–P6）全部处理完；P6 的两个主要文件已拆，剩下两处判断为"不值得拆"，理由写在上面。

## 验收

```
npx tsc --noEmit      # 通过
npx vitest run        # 45 文件 / 455 例全绿
npx vite build        # 通过
```