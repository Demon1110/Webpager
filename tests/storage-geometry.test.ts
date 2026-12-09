import { describe, expect, it } from 'vitest';
import { assetMetaFrom } from '../src/editor/assets/importAsset';
import { driftRows, statusOf } from '../src/editor/geometry/fingerprint';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import { importProject, serializeProject } from '../src/editor/storage/projectIO';

function projectWithContent() {
  const project = createEmptyProject('测试站');
  project.pages[0].root.children = [
    createElementNode('h1', { classList: ['text-2xl'], children: [createTextNode('标题')] })
  ];
  return project;
}

describe('工程 JSON 往返', () => {
  it('导出再导入结构一致', () => {
    const project = projectWithContent();
    const result = importProject(serializeProject(project));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.project).toEqual(project);
  });

  it('非法 JSON 拒绝打开', () => {
    const result = importProject('{not json');
    expect(result).toMatchObject({ ok: false, code: 'E-PARSE' });
  });

  it('超限文件拒绝', () => {
    const result = importProject('x'.repeat(5 * 1024 * 1024 + 1));
    expect(result).toMatchObject({ ok: false, code: 'E-PROJECT-SIZE' });
  });

  it('路径重复拒绝', () => {
    const project = projectWithContent();
    project.pages.push({ ...project.pages[0], id: 'p_dup' });
    const result = importProject(serializeProject(project));
    expect(result).toMatchObject({ ok: false, code: 'E-DUP-PATH' });
  });

  it('来自更高版本的存档拒绝（迁移器只往下迁，不往上猜）', () => {
    const project = projectWithContent();
    const raw = serializeProject(project).replace('"schemaVersion": 1', '"schemaVersion": 2');
    // P10 起：版本交给 storage/migrations 处理，高版本给的是更具体的 E-SCHEMA-NEWER
    expect(importProject(raw)).toMatchObject({ ok: false, code: 'E-SCHEMA-NEWER' });
  });

  it('节点数超限拒绝', () => {
    const project = createEmptyProject();
    const children = Array.from({ length: 1001 }, () => createElementNode('p', { children: [] }));
    project.pages[0].root.children = children;
    expect(importProject(serializeProject(project))).toMatchObject({ ok: false, code: 'E-NODE-LIMIT' });
  });
});

describe('几何指纹分档', () => {
  it('≤1px 视为一致，1–4px 轻微，>4px 漂移', () => {
    expect(statusOf(0)).toBe('match');
    expect(statusOf(1)).toBe('match');
    expect(statusOf(2)).toBe('near');
    expect(statusOf(4)).toBe('near');
    expect(statusOf(4.5)).toBe('drift');
  });

  it('漂移行带画布 / 导出的宽高，最多 6 条', () => {
    const entry = {
      nodeId: 'n_a',
      viewport: 768 as const,
      canvasRect: { x: 0, y: 0, w: 672, h: 240 },
      exportRect: { x: 0, y: 0, w: 224, h: 480 },
      deltaPx: 448,
      status: 'drift' as const
    };
    const rows = driftRows([entry, { ...entry, nodeId: 'n_b' }]);
    expect(rows[0]).toEqual({
      title: 'n_a @768',
      body: '偏差 448.0px · 画布 672×240 / 导出 224×480',
      tone: 'error'
    });
    expect(driftRows(Array.from({ length: 9 }, () => entry))).toHaveLength(6);
  });

  it('漂移行带上测量时的档位——档位没切是「差一整列」的第一现场', () => {
    const base = {
      nodeId: 'n_a',
      viewport: 768 as const,
      canvasRect: { x: 0, y: 0, w: 768, h: 240 },
      exportRect: { x: 0, y: 0, w: 384, h: 240 },
      deltaPx: 384,
      status: 'drift' as const
    };
    expect(driftRows([{ ...base, breakpoint: 'md' }])[0].body).toBe(
      '偏差 384.0px · 画布 768×240 / 导出 384×240 · 档 md'
    );
    expect(driftRows([{ ...base, breakpoint: null }])[0].body).toContain('档 未切');
    // 没带这个字段的旧数据保持原样，不多出尾巴
    expect(driftRows([base])[0].body).toBe('偏差 384.0px · 画布 768×240 / 导出 384×240');
  });

  it('导出缺规则时点出来——和「媒体查询没命中」是两种病', () => {
    const entry = {
      nodeId: 'n_a',
      viewport: 768,
      canvasRect: { x: 0, y: 0, w: 224, h: 129 },
      exportRect: { x: 0, y: 0, w: 720, h: 109 },
      deltaPx: 496,
      status: 'drift' as const,
      breakpoint: 'md',
      missingRules: ['md:grid-cols-3']
    };
    expect(driftRows([entry])[0].body).toBe(
      '偏差 496.0px · 画布 224×129 / 导出 720×109 · 档 md · 导出缺规则 md:grid-cols-3'
    );
  });
});

describe('素材元信息', () => {
  it('位图转 webp 文件名，alt 取文件名去扩展名且待确认', () => {
    const meta = assetMetaFrom({
      name: '产品 图.png',
      mime: 'image/webp',
      width: 1600,
      height: 900,
      bytes: 1234,
      origin: 'local'
    });
    expect(meta.fileName).toBe('产品 图.webp');
    expect(meta.alt).toBe('产品 图');
    expect(meta.altStatus).toBe('pending');
  });

  it('SVG 保留后缀', () => {
    const meta = assetMetaFrom({ name: 'logo.svg', mime: 'image/svg+xml', width: 0, height: 0, bytes: 10, origin: 'local' });
    expect(meta.fileName).toBe('logo.svg');
  });
});
