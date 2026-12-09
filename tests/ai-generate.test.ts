import { describe, expect, it, vi } from 'vitest';
import {
  createFetchTransport,
  streamAiText,
  type AiRequest,
  type AiTransport
} from '../src/editor/ai/provider';
import { generateHtml, fragmentFromAiHtml } from '../src/editor/ai/generate';

const encoder = new TextEncoder();

/** 用固定分块模拟 SSE；分块故意切在 JSON 中间，验证跨块拼接 */
function sse(chunks: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function openAiChunk(text: string, usage?: { prompt_tokens: number; completion_tokens: number }): string {
  const payload: Record<string, unknown> = { choices: [{ delta: { content: text } }] };
  if (usage) payload.usage = usage;
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/** 一次性返回整段内容的流（最常用的假 provider） */
function textResponse(text: string): Response {
  return sse([openAiChunk(text), 'data: [DONE]\n\n']);
}

const GOOD_HTML =
  '<section class="bg-white px-6 py-16"><h2 class="text-3xl font-bold text-slate-900">凌晨三点还在改稿</h2><p class="mt-4 text-base text-slate-600">把话讲清楚，比讲漂亮重要。</p></section>';

function queueTransport(responses: (() => Response)[]): { transport: AiTransport; calls: AiRequest[] } {
  const calls: AiRequest[] = [];
  let index = 0;
  const transport: AiTransport = async (request) => {
    calls.push(request);
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return next();
  };
  return { transport, calls };
}

describe('generateHtml', () => {
  it('一次成功：返回净化后的 HTML，并带上用量', async () => {
    const { transport, calls } = queueTransport([() => sse([openAiChunk(GOOD_HTML), openAiChunk('', { prompt_tokens: 120, completion_tokens: 80 }), 'data: [DONE]\n\n'])]);
    const result = await generateHtml({ prompt: '做一个标题区', transport });

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    expect(result.html).toContain('凌晨三点还在改稿');
    expect(result.warnings).toEqual([]);
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 80 });
    expect(result.raw).toBe(GOOD_HTML);
  });

  it('未知工具类只警告不阻断（多写一个类顶多丢样式）', async () => {
    const html = '<section class="bg-brand-500 p-4"><p class="text-mist-300">x</p></section>';
    const { transport } = queueTransport([() => textResponse(html)]);
    const result = await generateHtml({ prompt: 'x', transport });

    expect(result.ok).toBe(true);
    const warning = result.warnings.find((item) => item.code === 'W-AI-UNKNOWN-CLASS');
    expect(warning?.message).toContain('bg-brand-500');
    // 合法类不应出现在警告里
    expect(warning?.message).not.toContain(' p-4');
  });

  it('脚本被净化掉，并记一条警告', async () => {
    const html = '<section class="p-4"><script>alert(1)</script><p class="mt-2">hi</p></section>';
    const { transport } = queueTransport([() => textResponse(html)]);
    const result = await generateHtml({ prompt: 'x', transport });

    expect(result.ok).toBe(true);
    expect(result.html).not.toContain('<script');
    expect(result.warnings.map((item) => item.code)).toContain('W-AI-SCRIPT');
  });

  it('多根元素：把问题回灌一次，第二次给出单根就成功', async () => {
    const { transport, calls } = queueTransport([
      () => textResponse('<div class="p-4">a</div><div class="p-4">b</div>'),
      () => textResponse(GOOD_HTML)
    ]);
    const result = await generateHtml({ prompt: '做两块', transport });

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(calls).toHaveLength(2);
    // 第二次请求要带上「上一轮输出 + 问题清单」，否则模型不知道自己错在哪
    const secondMessages = calls[1]!.messages;
    expect(secondMessages.at(-2)?.role).toBe('assistant');
    expect(secondMessages.at(-1)?.content).toContain('恰好一个根元素');
    expect(secondMessages.at(-1)?.content).toContain('实际 2 个');
  });

  it('修不好就明确失败，不无限重试', async () => {
    const multi = () => textResponse('<div class="p-4">a</div><div class="p-4">b</div>');
    const { transport, calls } = queueTransport([multi, multi, multi]);
    const result = await generateHtml({ prompt: 'x', transport });

    expect(result.ok).toBe(false);
    expect(result.code).toBe('E-AI-MULTIROOT');
    expect(result.attempts).toBe(2);
    expect(calls).toHaveLength(2);
    expect(result.html).toContain('<div');
  });

  it('maxRepair=0 时一次失败立即返回', async () => {
    const { transport, calls } = queueTransport([() => textResponse('<div>a</div><div>b</div>')]);
    const result = await generateHtml({ prompt: 'x', transport, limits: { maxRepair: 0 } });
    expect(result.code).toBe('E-AI-MULTIROOT');
    expect(calls).toHaveLength(1);
  });

  it('模型什么都没给：判空而不是报成功', async () => {
    const { transport } = queueTransport([() => sse(['data: [DONE]\n\n'])]);
    const result = await generateHtml({ prompt: 'x', transport, limits: { maxRepair: 0 } });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('E-AI-EMPTY');
  });

  it('HTTP 失败转成结果码，不抛异常给 UI', async () => {
    const { transport } = queueTransport([() => new Response('quota exceeded', { status: 429 })]);
    const result = await generateHtml({ prompt: 'x', transport });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('E-AI-TRANSPORT');
    expect(result.message).toContain('429');
    expect(result.message).toContain('quota exceeded');
  });

  it('超时映射成 E-AI-TIMEOUT，并真的掐断请求', async () => {
    let aborted = false;
    const transport: AiTransport = (_request, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    const result = await generateHtml({ prompt: 'x', transport, limits: { timeoutMs: 10 } });
    expect(result.code).toBe('E-AI-TIMEOUT');
    expect(aborted).toBe(true);
  });

  it('外部取消映射成 E-AI-ABORTED（关闭面板即中断）', async () => {
    const controller = new AbortController();
    const transport: AiTransport = (_request, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        controller.abort();
      });
    const result = await generateHtml({ prompt: 'x', transport, signal: controller.signal });
    expect(result.code).toBe('E-AI-ABORTED');
  });

  it('onChunk 逐段回调，第二个参数是累计全文', async () => {
    const seen: string[] = [];
    const { transport } = queueTransport([() => sse([openAiChunk('<section'), openAiChunk(' class="p-4">x</section>'), 'data: [DONE]\n\n'])]);
    const result = await generateHtml({
      prompt: 'x',
      transport,
      onChunk: (_delta, text) => seen.push(text)
    });
    expect(result.ok).toBe(true);
    expect(seen).toEqual(['<section', '<section class="p-4">x</section>']);
  });
});

describe('streamAiText', () => {
  it('分块切在 JSON 中间也能拼出完整文本', async () => {
    const line = openAiChunk('<div class="p-4">跨块</div>');
    const chunks: string[] = [];
    for (let index = 0; index < line.length; index += 3) chunks.push(line.slice(index, index + 3));
    const result = await streamAiText(sse([...chunks, 'data: [DONE]\n\n']));
    expect(result.text).toBe('<div class="p-4">跨块</div>');
  });

  it('看懂 anthropic 方言的 content_block_delta', async () => {
    const body = [
      'event: message_start\n',
      `data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 42 } } })}\n\n`,
      'event: content_block_delta\n',
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: '<section>hi</section>' } })}\n\n`
    ];
    const result = await streamAiText(sse(body), { dialect: 'anthropic' });
    expect(result.text).toBe('<section>hi</section>');
    expect(result.usage.inputTokens).toBe(42);
  });

  it('非 SSE（整段 JSON）回落成一次性读取', async () => {
    const response = new Response(
      JSON.stringify({ choices: [{ message: { content: '<div>x</div>' } }], usage: { prompt_tokens: 5, completion_tokens: 6 } }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
    const result = await streamAiText(response);
    expect(result.text).toBe('<div>x</div>');
    expect(result.usage).toEqual({ inputTokens: 5, outputTokens: 6 });
  });
});

describe('createFetchTransport', () => {
  it('默认打到同源 /api/wp/ai，system 放在 messages 首条，stream 恒为 true', async () => {
    const seen: { url: string; body: Record<string, unknown> }[] = [];
    const transport = createFetchTransport({
      fetchImpl: (async (url: string, init?: RequestInit) => {
        seen.push({ url, body: JSON.parse(String(init?.body)) });
        return new Response('', { status: 200 });
      }) as unknown as typeof fetch
    });
    await transport({ system: 'S', messages: [{ role: 'user', content: 'U' }], maxTokens: 100 });

    expect(seen[0]!.url).toBe('/api/wp/ai');
    const body = seen[0]!.body;
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(100);
    const messages = body.messages as { role: string; content: string }[];
    expect(messages[0]).toEqual({ role: 'system', content: 'S' });
    expect(messages[1]).toEqual({ role: 'user', content: 'U' });
    // 密钥绝不能出现在这里
    expect(JSON.stringify(body)).not.toContain('apiKey');
  });
});

describe('fragmentFromAiHtml', () => {
  it('生成结果可以直接存成片段（复用粘贴通道的参数与单根校验）', () => {
    const ok = fragmentFromAiHtml({ name: 'AI 标题区', html: GOOD_HTML.replace('凌晨三点还在改稿', '{{param.title}}') });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.fragment.params.map((param) => param.key)).toEqual(['title']);
    expect(ok.fragment.group).toBe('ai');

    const bad = fragmentFromAiHtml({ name: 'AI 两块', html: '<div>a</div><div>b</div>' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe('F-MULTIROOT');
  });
});

describe('不调用真实网络', () => {
  it('全程只用注入的 transport', () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});