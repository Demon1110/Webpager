/**
 * 生成管线：提示词 → 模型 → 净化 → 校验 → 一次修复 → 可落地 HTML。
 *
 * 关键判断：**不让模型直接输出节点 JSON**。节点模型里全是编辑器私有语义
 * （children / slots / style 令牌 / params / schemaVersion），让模型一次答对结构和视觉，
 * 错一个字段就整棵丢弃；HTML 是它的强项，也是项目里已经跑了两年的输入格式
 * （粘贴通道：ParsePipeline → sanitizeHtml → 单根校验）。
 *
 * 所以这里只做三件事：
 *   1. 调 provider，拿到原文（流式或有头有尾都行）；
 *   2. 过一遍**既有的**解析管线做净化，绝不另写一套白名单；
 *   3. 判定「能不能落地」（单根、非空），失败时把问题清单回灌一次。
 *
 * 校验里唯一的新东西是类名：`ruleForClass`（运行时同一个函数）判不出来的类只记警告、
 * 不阻断——模型多写一个类顶多丢样式，拦下整段反而更糟。
 */
import type { ParsePipeline } from '../parse/pipeline';
import { defaultParsePipeline } from '../parse/pipeline';
import { ruleForClass } from '../tailwind/runtime';
import { createFragmentFromHtml, type CreateFragmentResult } from '../fragments/createFromHtml';
import {
  AiTransportError,
  streamAiText,
  type AiDialect,
  type AiFailureCode,
  type AiMessage,
  type AiTransport,
  type AiUsage
} from './provider';
import { buildSystemPrompt, buildUserMessage, type AiProjectBrief } from './prompt';

export interface AiProblem {
  code: string;
  /** 出问题的位置：`root` / 类名 / 标签名，方便用户和模型对上号 */
  where?: string;
  message: string;
}

export interface AiLimits {
  maxTokens?: number;
  /** 整次生成（含修复轮）的超时，默认 60s */
  timeoutMs?: number;
  /** 修复轮数，默认 1；设 0 表示一次失败就直接返回 */
  maxRepair?: number;
}

export const DEFAULT_AI_LIMITS: Required<AiLimits> = {
  maxTokens: 8000,
  timeoutMs: 60_000,
  maxRepair: 1
};

export interface AiGenerateOptions {
  prompt: string;
  transport: AiTransport;
  /** 项目现状摘要（主题令牌 / 断点 / 已有片段） */
  brief?: AiProjectBrief;
  /** 覆盖默认 system 提示词（调试或自定义契约时用） */
  system?: string;
  /** 「改写选中区块」时传子树 HTML */
  selectionHtml?: string;
  maxContextChars?: number;
  dialect?: AiDialect;
  limits?: AiLimits;
  signal?: AbortSignal;
  onChunk?: (delta: string, text: string) => void;
  /** 换解析管线（插件加了自定义 stage 时用） */
  pipeline?: ParsePipeline;
}

export interface AiGenerateResult {
  ok: boolean;
  /** 失败码；`ok` 为 true 时不存在 */
  code?: AiFailureCode;
  /** 给人看的一句话（不直接用模型的话，避免它自说自话） */
  message?: string;
  /** 净化后的 HTML：成功时可直接落地，失败时也可能有（用于「查看原文」） */
  html?: string;
  problems: AiProblem[];
  warnings: AiProblem[];
  attempts: number;
  usage: AiUsage;
  /** 模型最后一次原文 */
  raw?: string;
}

interface Inspection {
  html: string;
  problems: AiProblem[];
  warnings: AiProblem[];
}

const WRAP_ID = '__wp_ai_inspect';

/**
 * 只是「能不能落地」的判定，不做安全处理——安全已经由管线里的 sanitize stage 完成。
 * 顺序也有讲究：先净化再数根，否则 `<script>` 会被算成第二个根。
 */
function inspect(html: string, pipeline: ParsePipeline): Inspection {
  const parsed = pipeline.run(html);
  const cleaned = parsed.html.trim();
  const problems: AiProblem[] = [];
  const warnings: AiProblem[] = [];

  const doc = new DOMParser().parseFromString(`<div id="${WRAP_ID}">${cleaned}</div>`, 'text/html');
  const wrap = doc.getElementById(WRAP_ID);
  const roots = wrap ? [...wrap.children] : [];

  if (roots.length === 0) {
    problems.push({ code: 'E-AI-EMPTY', where: 'root', message: '没有可用的元素（输出为空或只有被剥离的标签）' });
  } else if (roots.length > 1) {
    problems.push({
      code: 'E-AI-MULTIROOT',
      where: 'root',
      message: `要求恰好一个根元素，实际 ${roots.length} 个：${roots
        .slice(0, 5)
        .map((node) => node.tagName.toLowerCase())
        .join('、')}`
    });
  }

  if (wrap) {
    const unknown = new Set<string>();
    for (const element of wrap.querySelectorAll('[class]')) {
      for (const token of (element.getAttribute('class') ?? '').split(/\s+/)) {
        if (!token) continue;
        if (!ruleForClass(token, 'canvas')) unknown.add(token);
      }
    }
    if (unknown.size > 0) {
      warnings.push({
        code: 'W-AI-UNKNOWN-CLASS',
        message: `${unknown.size} 个类不在工具集内，画布里不会生效：${[...unknown].slice(0, 8).join(' ')}`
      });
    }
  }

  if (parsed.stats.removedScripts > 0) {
    warnings.push({ code: 'W-AI-SCRIPT', message: `剥离了 ${parsed.stats.removedScripts} 段脚本` });
  }
  if (parsed.stats.removedStyles > 0) {
    warnings.push({ code: 'W-AI-STYLE', message: `剥离了 ${parsed.stats.removedStyles} 处内联样式，样式请用工具类表达` });
  }

  return { html: cleaned, problems, warnings };
}

/** 回灌给模型的话：只列硬错误，类名警告太多了会把它带偏 */
function buildRepairMessage(problems: AiProblem[], previous: string): string {
  const list = problems.map((problem, index) => `${index + 1}. ${problem.message}`).join('\n');
  return `上面的输出无法落地，问题如下：
${list}

请重新输出完整的一段 HTML，满足：恰好一个根元素、只用允许的标签与工具类、不要解释。
上一次的输出供参考（不要照抄结构错误）：
${previous.slice(0, 1200)}`;
}

function mergeUsage(target: AiUsage, next: AiUsage): void {
  if (next.inputTokens !== undefined) target.inputTokens = (target.inputTokens ?? 0) + next.inputTokens;
  if (next.outputTokens !== undefined) target.outputTokens = (target.outputTokens ?? 0) + next.outputTokens;
}

/**
 * 生成一段可落地的 HTML。
 *
 * 失败一律返回结果对象而不是抛异常：调用方是 UI，它需要的是「显示什么」，
 * 不是 `try/catch`。超时 / 取消 / 传输失败三种情况分别有码，宿主可以决定要不要 toast。
 */
export async function generateHtml(options: AiGenerateOptions): Promise<AiGenerateResult> {
  const limits = { ...DEFAULT_AI_LIMITS, ...options.limits };
  const pipeline = options.pipeline ?? defaultParsePipeline;
  const system = options.system ?? buildSystemPrompt(options.brief);
  const messages: AiMessage[] = [
    { role: 'user', content: buildUserMessage({ prompt: options.prompt, selectionHtml: options.selectionHtml, maxContextChars: options.maxContextChars }) }
  ];

  const usage: AiUsage = {};
  let attempts = 0;
  let raw = '';
  let lastHtml = '';
  let problems: AiProblem[] = [];
  let warnings: AiProblem[] = [];

  const maxAttempts = Math.max(1, 1 + Math.max(0, limits.maxRepair));

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limits.timeoutMs);
    const forwardAbort = (): void => controller.abort();
    options.signal?.addEventListener('abort', forwardAbort);

    try {
      const response = await options.transport(
        { system, messages, maxTokens: limits.maxTokens, temperature: 0.3 },
        controller.signal
      );
      const stream = await streamAiText(response, {
        dialect: options.dialect,
        signal: controller.signal,
        onChunk: options.onChunk
      });
      mergeUsage(usage, stream.usage);
      raw = stream.text;
    } catch (error) {
      if (options.signal?.aborted) {
        return { ok: false, code: 'E-AI-ABORTED', message: '已取消', problems, warnings, attempts, usage };
      }
      if (timedOut) {
        return {
          ok: false,
          code: 'E-AI-TIMEOUT',
          message: `超过 ${Math.round(limits.timeoutMs / 1000)} 秒没有结果`,
          problems,
          warnings,
          attempts,
          usage
        };
      }
      const message = error instanceof AiTransportError ? error.message : `AI 请求失败：${(error as Error).message}`;
      return { ok: false, code: 'E-AI-TRANSPORT', message, problems, warnings, attempts, usage, raw };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', forwardAbort);
    }

    const checked = inspect(raw, pipeline);
    lastHtml = checked.html;
    problems = checked.problems;
    warnings = checked.warnings;

    if (problems.length === 0) {
      return { ok: true, html: checked.html, problems, warnings, attempts, usage, raw };
    }
    if (attempts < maxAttempts) {
      messages.push(
        { role: 'assistant', content: raw },
        { role: 'user', content: buildRepairMessage(problems, raw) }
      );
    }
  }

  return {
    ok: false,
    code: (problems[0]?.code as AiFailureCode | undefined) ?? 'E-AI-EMPTY',
    message: problems[0]?.message ?? '生成结果不可用',
    html: lastHtml,
    problems,
    warnings,
    attempts,
    usage,
    raw
  };
}

/**
 * 把生成结果存成可插入的片段（复用粘贴通道的入参校验与参数收集）。
 * 失败码沿用 `E-FRAG-*` / `F-MULTIROOT`，宿主不必为 AI 单独写一套判断。
 */
export function fragmentFromAiHtml(input: { name: string; html: string; group?: string }): CreateFragmentResult {
  return createFragmentFromHtml({ name: input.name, html: input.html, group: input.group ?? 'ai' });
}