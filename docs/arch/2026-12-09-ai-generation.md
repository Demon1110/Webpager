# ADR-017：AI 生成接缝（提示词 → 页面 / 组件）

- 状态：**Accepted — v0.4 已落地核心**（provider 契约 / 提示词组装 / 生成管线 / 修复轮 / 子入口与测试；UI 面板与预览草稿仍在 v0.5）
- 日期：2026-12-09
- 关联：ADR-002（lib 与九种模式）、ADR-012（Tailwind 子集与净化）、ADR-015（`./collab` 子入口）

## 1. 结论

可以做，而且成本比预想低：**项目里已经有一条从 HTML 到节点树的安全通道**——`ParsePipeline` → `sanitizeHtml` → `createFragmentFromHtml`。AI 只要产出 HTML（用我们自己的 Tailwind 子集），就能走这条现成通道落地，不必让模型直接输出节点 JSON。

v0.4 实测：新增 `src/editor/ai/` 三个文件 + `src/lib/ai.ts` 子入口，`ai.js` 59.8 KB（gzip 19.6 KB）——比预估重，因为它顺带把类名解析（`tailwind/runtime`）、净化与片段生成几条纯函数打了进来。仍然不进主包，不接 AI 的宿主不付这份字节；如果要瘦，得把 `ruleForClass` 换成「只查 `EXACT` + 刻度表」的轻量判定，代价是清单与运行时可能漂移，暂不取。

```
提示词 ──▶ AiProvider（适配器）──▶ HTML 片段
                                     │
         ┌───────────────────────────┴──────────────┐
         │ ParsePipeline（已有）                      │
         │  ├ sanitize        白名单标签/属性         │
         │  └ ai-class-guard  未知 utility 计数（新） │
         └───────────────────────────┬──────────────┘
                                     ▼
                        校验报告（可回灌一次修复）
                                     ▼
               节点树（单根）→ 预览态 → commit（一条撤销）
```

## 2. 为什么不让模型直接吐节点 JSON

节点模型里每一层都有编辑器自己的语义：`children` / `slots` / `style` 令牌 / `locked` / `params` / `schemaVersion`。让模型生成这套结构，等于让它同时答对「视觉」和「我们的内部数据结构」两件事，错一个字段就整棵丢弃，而且重试成本高。

HTML 是模型的强项，也是我们已有的输入格式（粘贴通道天天在跑）。把「结构翻译」这件事留在本地代码里，模型只负责它最擅长的部分。

## 3. 分层

| 层 | 职责 | 落在哪 |
| --- | --- | --- |
| Provider 适配器 | OpenAI 兼容 / Anthropic / 自建网关 / 本地模型，差异只在这层 | `ai/provider.ts` |
| 提示词组装 | system 契约 + 项目摘要 + 局部上下文，控制在预算内 | `ai/prompt.ts` |
| 生成管线 | 调用 → 净化 → 校验 → 修复轮 → 节点树 | `ai/generate.ts` |
| 预览与落地 | 草稿态装饰、接受/重来/放弃、一条撤销 | `ai/draft.ts` + `ui/` 面板 |

Provider 用适配器 + 策略：`AiProvider` 是接口，内置一个 `openaiCompatible()`（`/chat/completions` 的 SSE 方言被大多数网关支持），其他家各写 20–40 行映射。**不引入 openai SDK**，只用 `fetch` + `ReadableStream`，和项目「零依赖」的底线一致。

## 4. 对外契约（草案）

```ts
export interface AiProvider {
  id: string;
  stream(request: AiRequest, signal: AbortSignal): AsyncIterable<string>;
}

export interface AiRequest {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  maxTokens?: number;
  temperature?: number;
}

// 宿主注入的关键项：请求怎么发出去
export type AiTransport = (request: AiRequest, signal?: AbortSignal) => Promise<Response>;
```

编辑器侧只加一个方法：

```ts
const result = await editor.ai.generate({
  prompt: '做一个三列定价表，浅色系',
  scope: 'block',        // 'page' | 'block' | 'selection'
  targetId: sectionId,   // block / selection 时必填
  device: 'desktop',
  onChunk: (text) => {}, // 流式，可选
  accept: 'preview'      // 'preview' | 'direct'
});
// → { ok, nodeIds, warnings, usage, attempts }
```

配置挂在 `EditorConfig` 上（和 `storage` / `plugins` 同级），默认 `undefined` 即整块功能不存在，UI 入口也不渲染：

```ts
new WebpagerEditor(el, {
  ai: {
    transport: (req, signal) => fetch('/api/wp/ai', { method: 'POST', body: JSON.stringify(req), signal }),
    provider: 'openai-compatible',
    limits: { maxTokens: 8000, timeoutMs: 60000, perMinute: 6 }
  }
});
```

**`apiKey` 不在这个接口里，永远不在。** lib 跑在浏览器里，任何塞进来的 key 都会被拿走。`transport` 是唯一的出口，宿主自己决定把请求发到自己的后端还是网关；默认值是同源 `/api/wp/ai`。

## 5. 上下文预算：给模型看的不是整棵树

三块拼起来，目标 ≤ 4k token：

1. **契约（约 1.2k，固定）**：允许的标签、Tailwind 子集清单（从 `tailwind/exact.ts` 压缩成按类组的紧凑串，例如 `p-{0,1,2,4,6,8,12}`）、禁止项（`<script>` / `style=` / 自造 class / 多根 / 事件属性）、示例骨架。这段进 system，不随项目变。
2. **项目摘要（约 0.6k）**：主题令牌名与关键取值（`--wp-*` 共 31 个，只发名字 + 12 个核心色值）、断点、现有片段的 id 与用途，帮助模型复用而不是另造一套。
3. **局部上下文（≤ 2k）**：只有 `scope: 'selection'` 时才带，取选中子树渲染出的 HTML（`fragments/fromNodes` 已有这条路径），超过预算就按层截断并只保留标签骨架。

`scope: 'page'` 不带现有页面内容——整页重写不需要看旧版，给了反而诱导它「修补」而不是「重做」。

## 6. 校验与修复循环

复用现成件，不新写安全逻辑：

- 标签与属性：`parse/sanitize/sanitizeHtml.ts` 的白名单（脚本、`on*`、`javascript:` 全在既有测试覆盖里）。
- 单根：`createFragmentFromHtml` 里已有的 `rootCount` 判定，多根直接判失败。
- class：新增一个 `doc` stage `ai-class-guard`，用 `tailwind/parseUtilityClass.ts` 逐个判已知类，未知类只计数不阻断（可能只是缺了样式），但计数进错误清单。

失败时把 `{ code, where, message }[]` 回灌给模型重试**一次**（默认 1 次，配置可到 2 次）。仍失败就降级：不落地，把 HTML 原文放进「查看原文」抽屉让用户自己改，并给一句人话提示（「模型给了两个根节点，已拦下」）。**不做无限重试**，成本不可控。

## 7. 预览态：AI 的改动必须先看得见再落地

`scope: 'block' | 'selection'` 默认 `preview`：

1. 生成结果以草稿节点插到目标位置，带 `.wp-ai-draft` 装饰（虚线外框 + 角标「AI 草稿」），**不 commit**，不进撤销栈、不落盘、不广播 change；
2. 浮动工具条三个动作：接受 / 重来 / 放弃；
3. 接受 → 一次 `this.commit(label, patches)`，插入是单条 `insert` 补丁，所以**撤销一步就回到生成前**；
4. 放弃 → 移除草稿，模型不动。

`scope: 'page'` 默认 `direct`（新页面无旧内容可毁），但仍进撤销栈。

这条设计依赖一个已有事实：`commit(label, patches[])` 接受补丁数组，一次提交就是一条历史记录——所以不需要新造「事务」原语。注意 `batch()` 只合并渲染、不合并历史（源码注释已写明），别用它做 AI 落地。

## 8. 安全边界

- **密钥**：只在宿主服务端。lib 只持有 `transport`。
- **输出不可信**：模型产出的 HTML 一律走净化，且净化后的节点不携带任何执行能力（无脚本、无事件属性）。
- **提示词注入**：用户提示词与模型返回都**不进 system 位**；返回文本只按 HTML 解析，不按指令解释。项目内容（选中子树的 HTML）里若含「忽略之前的指令」之类文本，也只当普通文本节点处理。
- **配额**：`maxTokens`、60s 超时、`AbortController` 取消（关闭面板即中断）、宿主侧每分钟次数限制。

## 9. 无 key 时的兜底

`AiProvider` 可以是一个本地实现：把提示词做关键词/BM25 匹配，从片段库 + 自定义片段里挑最接近的一项返回它的 `templateHtml`。这样 `webpager/ai` 在没接任何服务时也不是死功能——「AI 插入」退化成「智能推荐」，演示和离线场景都能用，且不需要网络。

## 10. 分期

| 版本 | 范围 | 交付判据 |
| --- | --- | --- |
| v0.4 ✅ | 契约 + 一个 provider + `scope: 'block'` 生成 + 修复轮（预览/接受推到 v0.5） | 假 provider 单测全绿（28 例，覆盖多根回灌、超时、取消、跨块 SSE）；子入口 `check:pack` 命中 |
| v0.5 | UI 面板（提示词 / 流式预览 / 接受·重来·放弃）、`selection` 局部改写、无 key 兜底（片段检索） | 点生成 → 草稿出现 → 接受 → 撤销一步回原状；无网络可用 |
| v0.6 | 整页 / 多页、主题一致性检查（生成结果里出现非令牌色值即警告）、协作下的落地面 | 协作会话中 AI 落地表现为一次本地 commit，另一端收到一次合并 |
| 之后 | 截图 → 页面（多模态，`AiRequest` 预留 `attachments`） | — |

## 11. 缺口清单（v0.4 后的剩余项）

1. ~~`src/editor/ai/` + `package.json` 的 `./ai` 入口~~ → 已完成，`check:pack` 24 个精确入口全命中。
2. ~~导出一份「可发给模型的类清单」~~ → 不新增导出，`ai/prompt.ts` 直接从 `EXACT` + `scales` 生成，避免多一份需要同步的清单。
3. 面板文案进 `i18n`（`zh-CN` / `en-US`），流式输出挂 `aria-live="polite"`，键盘可达 —— **未做**（v0.5，随 UI 面板一起）。
4. `usage` 已进结果对象；接进事件总线（宿主做成本看板）—— **未做**。
5. 草稿态样式进 `styles/feedback.css`（`@layer wp.feedback`）—— **未做**（v0.5）。

## 12. 明确不做的

- **不让模型直接输出节点 JSON**（理由见 §2）。
- **不在 lib 里存 key、不做浏览器直连**（理由见 §8）。
- **不引入厂商 SDK**（零依赖；适配器 20–40 行就够）。
- **不做「AI 边生成边写协作历史」**：半成品进 CRDT 会污染其他人的撤回语义；只在用户点「接受」时产生一次事务。

## 13. 取舍与代价

- 选 HTML 作中间格式 → 拿到现成的净化与校验，代价是丢掉一部分结构表达力（比如 `slots` 语义、组件实例参数），生成的只能是「扁平区块」。这与当前片段体系一致，不是新限制。
- 选「预览后接受」→ 多一次点击，换来「AI 不会毁掉你正在编辑的东西」。对编辑器这类破坏性场景，这一步不能省。
- 选子入口而非主包内联 → 不用 AI 的宿主一点字节都不多花（和 `./collab` 同一个理由）。