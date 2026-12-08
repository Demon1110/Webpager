import { describe, expect, it } from 'vitest';
import { isSafeUrl, sanitizeHtml, sanitizeRichText } from '../src/editor/sanitize/sanitizeHtml';

/** 完成判据要求的 12 组 XSS payload */
export const XSS_PAYLOADS = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<svg onload=alert(1)></svg>',
  '<a href="javascript:alert(1)">点我</a>',
  '<a href="vbscript:msgbox(1)">点我</a>',
  '<iframe src="https://evil.example"></iframe>',
  '<div style="background:url(javascript:alert(1))">x</div>',
  '<div style="width:expression(alert(1))">x</div>',
  '<button data-href="javascript:alert(1)">按钮</button>',
  '<form><input name="a" onfocus="alert(1)"></form>',
  '<object data="evil.swf"></object>',
  '<div onmouseover="alert(1)">悬停</div>'
];

describe('sanitizeHtml', () => {
  it.each(XSS_PAYLOADS)('剥离危险构造：%s', (payload) => {
    const result = sanitizeHtml(payload);
    const lower = result.html.toLowerCase();
    expect(lower).not.toContain('<script');
    expect(lower).not.toContain('javascript:');
    expect(lower).not.toContain('onerror');
    expect(lower).not.toContain('onload');
    expect(lower).not.toContain('onmouseover');
    expect(lower).not.toContain('onfocus');
    expect(lower).not.toContain('expression(');
    expect(lower).not.toContain('<iframe');
    expect(lower).not.toContain('<object');
    expect(lower).not.toContain('<form');
  });

  it('保留类名与安全结构', () => {
    const result = sanitizeHtml('<section class="p-8"><h2>标题</h2><p>正文</p></section>');
    expect(result.html).toContain('class="p-8"');
    expect(result.html).toContain('<h2>标题</h2>');
    expect(result.removedTags).toBe(0);
  });

  it('行内语义标签在正文通道保留', () => {
    const result = sanitizeHtml('<p>粗<strong>体</strong>与<em>斜</em></p>');
    expect(result.html).toContain('<strong>体</strong>');
    expect(result.html).toContain('<em>斜</em>');
  });

  it('button 无链接保留 button 语义，并补 type=button', () => {
    const result = sanitizeHtml('<button class="btn">按钮</button>');
    expect(result.html).toContain('<button class="btn" type="button">');
    expect(result.html).not.toContain('<span');
    expect(result.convertedButtons).toBe(0);
  });

  it('button 带不安全 data-href 只丢链接，仍保留 button', () => {
    const result = sanitizeHtml('<button class="btn" data-href="javascript:alert(1)">按钮</button>');
    expect(result.html).toContain('<button class="btn" type="button">');
    expect(result.html).not.toContain('javascript:');
  });

  it('button 带安全 data-href 转 a', () => {
    const result = sanitizeHtml('<button data-href="/about.html">去关于</button>');
    expect(result.html).toContain('<a href="/about.html">');
  });

  it('target=_blank 补 rel', () => {
    const result = sanitizeHtml('<a href="https://example.com" target="_blank">外链</a>');
    expect(result.html).toContain('rel="noopener noreferrer"');
  });
});

describe('isSafeUrl', () => {
  it('放行站内路径、锚点、http(s)、data:image', () => {
    for (const url of ['/', '/about.html', '#pricing', 'https://a.com', 'mailto:a@b.c', 'data:image/png;base64,AAA']) {
      expect(isSafeUrl(url)).toBe(true);
    }
  });

  it('拒绝 javascript: 与 data:text/html', () => {
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('data:text/html;base64,AAA')).toBe(false);
  });
});

describe('sanitizeRichText', () => {
  it('只放行 strong/em/b/i/a/br/ul/ol/li', () => {
    const result = sanitizeRichText('<p>段<strong>粗</strong><u>下划线</u><code>码</code></p>');
    expect(result.html).toContain('<strong>粗</strong>');
    expect(result.html).not.toContain('<u>');
    expect(result.html).not.toContain('<code>');
    expect(result.removedTags).toBeGreaterThan(0);
  });
});
