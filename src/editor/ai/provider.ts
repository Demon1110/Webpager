/**
 * AI 供应商适配层（`@demon1110/webpager/ai`）。
 *
 * 三条边界，决定了这个文件为什么长这样：
 *
 * 1. **密钥不进来。** 这里只有 `AiTransport`——「把请求发出去」由宿主实现。
 *    浏览器里的 key 藏不住，能拿到的只有同源后端或自家网关。
 *
 * 2. **不绑 SDK。** 只有 `fetch` + `ReadableStream`。厂商差异（请求体字段、SSE 增量的位置）
 *    收在 `AiDialect` 两个方言里，各十几行；加一家就多一个 `deltaOf` 分支。
 *
 * 3. **流式是默认。** 生成的 HTML 有几 KB，等全部返回再渲染会让面板空转十几秒；
 *    `onChunk` 让宿主能边收边显示，也让 `AbortSignal` 真的能掐断。
 */

export type AiRole = 'user' | 'assistant';

export interface AiMessage {
  role: AiRole;
  content: string;
}

export interface AiUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface AiRequest {
  system: string;
  messages: AiMessage[];
  maxTokens?: number;
  temperature?: number;
}

/**
 * 宿主唯一的必填项：把 `AiRequest` 变成一次 HTTP 响应。
 * 典型实现是同源后端 `/api/wp/ai`（见 `createFetchTransport`）。
 */
export type AiTransport = (request: AiRequest, signal?: AbortSignal) => Promise<Response>;

/** SSE 方言：决定「增量文本藏在哪一层 JSON 里」 */
export type AiDialect = 'openai' | 'anthropic';

export interface AiStreamOptions {
  dialect?: AiDialect;
  signal?: AbortSignal;
  /** 每收到一段增量就回调一次；第二个参数是累计到目前的全文 */
  onChunk?: (delta: string, text: string) => void;
}

export interface AiStreamResult {
  text: string;
  usage: AiUsage;
  finishReason?: string;
}

export type AiFailureCode =
  | 'E-AI-EMPTY'
  | 'E-AI-TRANSPORT'
  | 'E-AI-TIMEOUT'
  | 'E-AI-ABORTED'
  | 'E-AI-MULTIROOT';

/** 传输层失败：带状态码，宿主可以据此区分「额度用光」与「网断了」 */
export class AiTransportError extends Error {
  readonly code = 'E-AI-TRANSPORT' as const;
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AiTransportError';
    this.status = status;
  }
}

export interface OpenAiTransportOptions {
  /** 默认同源 `/api/wp/ai`；宿主后端自己补 key 再转发 */
  endpoint?: string;
  /** 透传给 fetch 的附加头（鉴权一般由后端做，这里只在特殊网关时用） */
  headers?: Record<string, string>;
  /** 模型名，默认交给后端决定 */
  model?: string;
  /** 测试注入 */
  fetchImpl?: typeof fetch;
}

/**
 * OpenAI 兼容的传输实现（`/chat/completions` 方言，绝大多数网关都认）。
 *
 * 注意这里**不读也不写** `apiKey`：如果宿主是浏览器直连厂商，就从参数里自己带；
 * 推荐做法是后端转发，这样额度、限流、日志都在服务端。
 */
export function createFetchTransport(options: OpenAiTransportOptions = {}): AiTransport {
  const endpoint = options.endpoint ?? '/api/wp/ai';
  const fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  return async (request, signal) => {
    const body = {
      model: options.model,
      stream: true,
      temperature: request.temperature ?? 0.3,
      max_tokens: request.maxTokens,
      messages: [{ role: 'system', content: request.system }, ...request.messages]
    };
    return fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...options.headers },
      body: JSON.stringify(body),
      signal
    });
  };
}

/** 从一段 SSE 载荷里取增量文本；方言差异只体现在这里 */
function deltaOf(dialect: AiDialect, payload: unknown, usage: AiUsage): string {
  if (!payload || typeof payload !== 'object') return '';
  const data = payload as Record<string, unknown>;
  if (dialect === 'anthropic') {
    const type = data.type;
    if (type === 'content_block_delta') {
      const delta = data.delta as { text?: string } | undefined;
      return delta?.text ?? '';
    }
    if (type === 'message_start') {
      const message = data.message as { usage?: { input_tokens?: number } } | undefined;
      if (message?.usage?.input_tokens !== undefined) usage.inputTokens = message.usage.input_tokens;
    }
    if (type === 'message_delta') {
      const output = data.usage as { output_tokens?: number } | undefined;
      if (output?.output_tokens !== undefined) usage.outputTokens = output.output_tokens;
    }
    return '';
  }
  const choices = data.choices as { delta?: { content?: string }; finish_reason?: string }[] | undefined;
  const choice = choices?.[0];
  const total = data.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
  if (total?.prompt_tokens !== undefined) usage.inputTokens = total.prompt_tokens;
  if (total?.completion_tokens !== undefined) usage.outputTokens = total.completion_tokens;
  return choice?.delta?.content ?? '';
}

/** 非流式回落：有些自建网关直接把整段 JSON 一次发完 */
async function readWhole(response: Response, dialect: AiDialect, usage: AiUsage): Promise<string> {
  const text = await response.text();
  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    if (dialect === 'anthropic') {
      const message = json as { content?: { text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      if (message.usage?.input_tokens !== undefined) usage.inputTokens = message.usage.input_tokens;
      if (message.usage?.output_tokens !== undefined) usage.outputTokens = message.usage.output_tokens;
      return (message.content ?? []).map((block) => block.text ?? '').join('');
    }
    const payload = json as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    if (payload.usage?.prompt_tokens !== undefined) usage.inputTokens = payload.usage.prompt_tokens;
    if (payload.usage?.completion_tokens !== undefined) usage.outputTokens = payload.usage.completion_tokens;
    return payload.choices?.[0]?.message?.content ?? '';
  } catch {
    // 已经是纯文本（或 HTML 本身）就直接当结果用
    return text;
  }
}

/**
 * 读 SSE 流并拼成全文。
 *
 * 分块边界会切断一行 JSON，所以这里维护 `buffer` 而不是逐 chunk `JSON.parse`——
 * 这是流式解析最常见的翻车点，测试里用 3 字节一段的极端切法守住。
 */
export async function streamAiText(response: Response, options: AiStreamOptions = {}): Promise<AiStreamResult> {
  const dialect = options.dialect ?? 'openai';
  const usage: AiUsage = {};
  const signal = options.signal;

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 200);
    throw new AiTransportError(`AI 请求失败（HTTP ${response.status}）${detail ? `：${detail}` : ''}`, response.status);
  }
  if (!response.body) {
    const text = await readWhole(response, dialect, usage);
    if (text) options.onChunk?.(text, text);
    return { text, usage };
  }

  // 有的网关（以及调试用的 mock）不开流，直接回一整段 JSON：先看 content-type 再决定怎么读
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType && !contentType.includes('event-stream')) {
    const text = await readWhole(response, dialect, usage);
    if (text) options.onChunk?.(text, text);
    return { text, usage };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let finishReason: string | undefined;

  const handleLine = (rawLine: string): void => {
    const line = rawLine.replace(/\r$/, '').trim();
    if (!line || line.startsWith(':') || line.startsWith('event:')) return;
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let json: unknown;
    try {
      json = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = deltaOf(dialect, json, usage);
    const reason = (json as { choices?: { finish_reason?: string }[] }).choices?.[0]?.finish_reason;
    if (reason) finishReason = reason;
    if (!delta) return;
    text += delta;
    options.onChunk?.(delta, text);
  };

  try {
    for (;;) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        handleLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } finally {
    reader.releaseLock?.();
  }

  return { text, usage, finishReason };
}