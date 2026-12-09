# AI 生成接缝（实现说明）

对应决策：`docs/arch/2026-12-09-ai-generation.md`（ADR-017）。本文只讲「代码在哪、怎么接、坑在哪」。

## 1. 文件分工

| 文件 | 职责 |
| --- | --- |
| `src/editor/ai/provider.ts` | `AiTransport` / `AiRequest` 契约，SSE 读取（跨块拼接），`openai` 与 `anthropic` 两种方言，`createFetchTransport` |
| `src/editor/ai/prompt.ts` | system 契约（标签白名单、工具类清单、禁止项、输出格式）、项目摘要、选区上下文与截断、token 粗估 |
| `src/editor/ai/generate.ts` | 生成 → 净化 → 校验 → 回灌一次修复 → 结果对象；`fragmentFromAiHtml` 转片段 |
| `src/lib/ai.ts` | 子入口 `@demon1110/webpager/ai` 的导出白名单 |

## 2. 数据流

```
prompt ──▶ transport（宿主实现，默认同源 /api/wp/ai）
       ◀── SSE / JSON（方言由 dialect 决定）
       ──▶ streamAiText 拼全文
       ──▶ defaultParsePipeline（既有的 sanitize stage）
       ──▶ inspect：单根？非空？类名认识吗？
             ├─ 硬错误（多根 / 空）→ 回灌一次 → 仍错则 ok: false
             └─ 无硬错误 → ok: true（警告照带）
```

**安全边界不在这一层重写**：净化复用 `parse/pipeline.ts` + `sanitize/sanitizeHtml.ts`，和粘贴通道同一条路径。这里只判断「能不能落地」。

## 3. 宿主后端长什么样

`transport` 默认 `POST /api/wp/ai`，body 是 `AiRequest`（`system` / `messages` / `maxTokens` / `temperature`）。后端补 key 后转发即可：

```ts
// 例：Node（任意框架），服务端才有 key
app.post('/api/wp/ai', async (req, res) => {
  const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      stream: true,
      max_tokens: req.body.maxTokens,
      temperature: req.body.temperature,
      messages: [{ role: 'system', content: req.body.system }, ...req.body.messages]
    })
  });
  res.status(upstream.status);
  res.setHeader('content-type', upstream.headers.get('content-type') ?? 'text/event-stream');
  for await (const chunk of upstream.body) res.write(chunk);
  res.end();
});
```

要点：**透传 `content-type`**。前端靠它区分 SSE 与整段 JSON；不透传会走成「一次读完」，流式预览失效（内容本身不会错）。

换成 Anthropic 时前端传 `dialect: 'anthropic'`，后端把 `system` 提到顶层字段、`messages` 不能带 system —— 差异全在后端那 10 行。

## 4. 错误码

| 码 | 何时 | UI 建议 |
| --- | --- | --- |
| `E-AI-TRANSPORT` | HTTP 非 2xx / 网络断 | 直接显示 `message`（含状态码），给「重试」 |
| `E-AI-TIMEOUT` | 超过 `limits.timeoutMs`（默认 60s） | 「太久没结果」，同样给重试 |
| `E-AI-ABORTED` | 调用方 `signal` 取消（关面板） | 不提示 |
| `E-AI-EMPTY` | 返回为空，或只有被剥离的标签 | 「模型没给出内容」，可换提示词 |
| `E-AI-MULTIROOT` | 两次都多根 | 提示「模型给了多个根元素」，暴露 `html` 让用户自己改 |

警告（不阻断）：`W-AI-UNKNOWN-CLASS`（类不在工具集，不会生效）、`W-AI-SCRIPT`（脚本被剥离）、`W-AI-STYLE`（内联样式被剥离）。

## 5. 预算

- system 提示词由 `classVocabulary()` 生成：`EXACT` 的整类 + 数字族压缩，加上 `scales.ts` 派生的刻度族（字号 / 圆角 / 行高 / 栅格列数…）。
- 一次生成的上下文目标 `PROMPT_BUDGET_TOKENS = 4000`；超了先砍 `selectionHtml`（`maxContextChars`，默认 6000 字符），契约不砍。
- 类清单只算一次并缓存——同一份请求要拼 3 次提示词，不重复扫 336 个键。

## 6. 测试

- `tests/ai-prompt.test.ts`：契约必含项、清单压缩形态与长度、变体只列真正支持的前缀、预算、截断行为。
- `tests/ai-generate.test.ts`：一次成功 / 未知类只警告 / 脚本被剥离 / 多根回灌后成功 / 修不好不无限重试 / 空输出 / HTTP 失败 / 超时 / 外部取消 / `onChunk` 累计 / SSE 跨块拼接 / anthropic 方言 / 整段 JSON 回落 / transport 不泄露 key / 片段转换。
- 全程不打真实网络：所有用例注入 `AiTransport`。

## 7. 还没做的（v0.5 / v0.6）

- **UI 面板**（提示词输入、流式预览、接受/重来/放弃）与草稿态装饰 `.wp-ai-draft`：需要 `app.ts` 接线与 i18n 文案，留给 v0.5。当前宿主可以自己拿 `result.html` 走 `fragmentFromAiHtml` + `fragment:insert`。
- **无 key 兜底**（片段库关键词检索）：接口已留好（`AiTransport` 可以是本地实现）。
- **协作落地面**：AI 结果落地应表现为一次本地 `commit`，另一端收到一次合并；现在由宿主自己决定调用时机。
- **多模态**（截图 → 页面）：`AiRequest` 需要加 `attachments`，属于破坏性变更，留到下个大版本。