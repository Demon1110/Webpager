/**
 * `@demon1110/webpager/ai` —— AI 生成子入口。
 *
 * 和 `./collab` 同一个理由单独成入口：不用 AI 的宿主一个字节都不该为它付。
 * 这个 chunk 自包含：只依赖模型的纯函数与解析管线，不碰 `app.ts`，
 * 所以它也能在无编辑器环境（Node 里预生成片段、CLI 批量造页）单独用。
 */
export {
  AiTransportError,
  createFetchTransport,
  streamAiText,
  type AiDialect,
  type AiFailureCode,
  type AiMessage,
  type AiRequest,
  type AiRole,
  type AiStreamOptions,
  type AiStreamResult,
  type AiTransport,
  type AiUsage,
  type OpenAiTransportOptions
} from '../editor/ai/provider';
export {
  buildSystemPrompt,
  buildUserMessage,
  classVocabulary,
  estimateTokens,
  PROMPT_BUDGET_TOKENS,
  truncateContext,
  variantVocabulary,
  type AiBriefFragment,
  type AiProjectBrief,
  type UserMessageInput
} from '../editor/ai/prompt';
export {
  DEFAULT_AI_LIMITS,
  fragmentFromAiHtml,
  generateHtml,
  type AiGenerateOptions,
  type AiGenerateResult,
  type AiLimits,
  type AiProblem
} from '../editor/ai/generate';