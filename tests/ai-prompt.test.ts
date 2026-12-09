import { describe, expect, it } from 'vitest';
import {
  buildSystemPrompt,
  buildUserMessage,
  classVocabulary,
  estimateTokens,
  PROMPT_BUDGET_TOKENS,
  truncateContext,
  variantVocabulary
} from '../src/editor/ai/prompt';

describe('提示词契约', () => {
  const system = buildSystemPrompt();

  it('带上白名单标签与「只用清单里的类」这条硬规则', () => {
    expect(system).toContain('section');
    expect(system).toContain('img');
    expect(system).toContain('不认识的类会被静默丢弃');
    expect(system).toContain('只输出一段 HTML');
  });

  it('类清单从运行时表生成，族取值被压成 { } 形式', () => {
    const vocabulary = classVocabulary();
    expect(vocabulary).toContain('grid-cols-{');
    expect(vocabulary).toContain('text-{');
    // 间距族按「族名 + 刻度样本」给，不逐个展开（展开要几千字符）
    expect(vocabulary).toContain('间距/尺寸族可用刻度');
    expect(vocabulary).toContain('px');
    // 不压缩的话是 300 多个整类、近 4k 字符；压缩后必须明显短于一份手写清单
    expect(vocabulary.length).toBeLessThan(6000);
    expect(vocabulary).not.toContain('p-4 p-6');
  });

  it('清单只算一次（同一份字符串），避免每次拼提示词重扫类表', () => {
    expect(classVocabulary()).toBe(classVocabulary());
  });

  it('变体表只列真正支持的前缀，不含 tailwind 的其它断点', () => {
    const variants = variantVocabulary();
    expect(variants).toContain('md');
    expect(variants).toContain('hover');
    expect(variants).not.toContain('3xl');
  });

  it('system 提示词留在预算内（低于整次预算的一半，给项目和选区留空间）', () => {
    expect(estimateTokens(system)).toBeLessThan(PROMPT_BUDGET_TOKENS / 2);
  });

  it('项目摘要只发名字与关键值，不发整张令牌表', () => {
    const withBrief = buildSystemPrompt({
      themeTokens: { '--wp-brand': '#0f766e', '--wp-fg': '#0f172a' },
      breakpoints: [{ id: 'md', width: 768 }],
      fragments: [{ id: 'hero-banner', name: '首屏大图' }],
      locale: 'zh-CN'
    });
    expect(withBrief).toContain('--wp-brand=#0f766e');
    expect(withBrief).toContain('md≥768px');
    expect(withBrief).toContain('首屏大图');
    expect(withBrief.length).toBeGreaterThan(system.length);
  });

  it('没有摘要时不出现空的「项目现状」段', () => {
    expect(system).not.toContain('项目现状');
  });
});

describe('上下文预算', () => {
  it('短文本原样返回', () => {
    expect(truncateContext('<div>hi</div>', 100)).toBe('<div>hi</div>');
  });

  it('超长时保留首尾并注明省略了多少字符', () => {
    const long = `${'a'.repeat(400)}${'b'.repeat(400)}`;
    const out = truncateContext(long, 200);
    expect(out.length).toBeLessThan(long.length);
    expect(out).toContain('中间 600 字符已省略');
    expect(out.startsWith('aaaa')).toBe(true);
    expect(out.endsWith('bbbb')).toBe(true);
  });

  it('选区上下文只在传了 HTML 时拼接', () => {
    expect(buildUserMessage({ prompt: '改一下' })).toBe('改一下');
    const withSelection = buildUserMessage({ prompt: '改一下', selectionHtml: '<section class="p-4">x</section>' });
    expect(withSelection).toContain('改一下');
    expect(withSelection).toContain('当前选中的区块');
    expect(withSelection).toContain('section');
  });

  it('选区超过上限时按 maxContextChars 截断', () => {
    const out = buildUserMessage({ prompt: '改', selectionHtml: 'x'.repeat(500), maxContextChars: 100 });
    expect(out).toContain('已省略');
  });
});