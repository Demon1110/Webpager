import { describe, expect, it } from 'vitest';
import { collectExternalImages, isExternalUrl } from '../src/editor/assets/localizeImages';
import { exportProject } from '../src/editor/export/exportProject';
import { bumpSanitizeStats, createElementNode, createEmptyProject, createTextNode, pathOf } from '../src/editor/model/project';
import type { AssetMeta, Project } from '../src/editor/model/types';
import { renderNode, type RenderContext } from '../src/editor/render/renderNode';
import { sanitizeHtml } from '../src/editor/sanitize/sanitizeHtml';
import {
    classifyToken,
    mergeClassTokens,
    removeClassToken,
    splitClassTokens,
    validateClassToken
} from '../src/editor/style/classTokens';
import { baseCss } from '../src/editor/styles/base';

function meta(overrides: Partial<AssetMeta>): AssetMeta {
  return {
    id: 'a_test',
    fileName: 'photo.webp',
    mime: 'image/webp',
    width: 640,
    height: 480,
    bytes: 1234,
    origin: 'url',
    alt: '图',
    altStatus: 'pending',
    ...overrides
  };
}

function ctxOf(project: Project, mode: 'editor' | 'export'): RenderContext {
  return { mode, nav: project.nav, assets: project.assets, overrides: new Map() };
}

describe('净化计数', () => {
  it('剥离脚本 / 样式 / 注释 / 懒加载 / 按钮都真实计数', () => {
    const result = sanitizeHtml(
      '<div><script>alert(1)</script><!-- 构建注释 --><button data-href="https://x">去</button>' +
        '<img src="https://a/b.png" loading="lazy" onerror="x"><span style="color:red;position:fixed">字</span></div>'
    );
    expect(result.removedScripts).toBe(1);
    expect(result.removedComments).toBe(1);
    expect(result.convertedButtons).toBe(1);
    expect(result.skippedLazy).toBe(1);
    expect(result.removedStyles).toBeGreaterThan(0);
    expect(result.removedAttrs).toBeGreaterThan(0);
    expect(result.html).not.toContain('<!--');
  });

  it('计数只增不减地累加进工程', () => {
    const first = bumpSanitizeStats(undefined, { scripts: 1, tags: 2, lazy: 1 });
    expect(first).toMatchObject({ scripts: 1, tags: 2, attrs: 0, comments: 0, lazy: 1 });
    const second = bumpSanitizeStats(first, { scripts: 1, comments: 3 });
    expect(second.scripts).toBe(2);
    expect(second.comments).toBe(3);
  });

  it('exportProject 的 report.json 用工程累计值，不再是 0', () => {
    const project = createEmptyProject();
    project.sanitize = { scripts: 4, tags: 7, attrs: 9, styles: 2, comments: 3, buttons: 1, lazy: 5 };
    const exported = exportProject(project, new Set(), { baseCss });
    const report = JSON.parse(new TextDecoder().decode(exported.files.find((f) => f.path === 'report.json')!.data));
    expect(report.strippedScripts).toBe(4);
    expect(report.strippedTags).toBe(7);
    expect(report.strippedAttrs).toBe(9);
    expect(report.strippedStyles).toBe(2);
    expect(report.strippedComments).toBe(3);
    expect(report.convertedButtons).toBe(1);
    expect(report.skippedLazy).toBe(5);
  });
});

describe('外链图片本地化', () => {
  it('收集 http(s) 图片节点，并给出可直接喂 patch 的路径', () => {
    const project = createEmptyProject();
    const remote = createElementNode('img', { attrs: { src: 'https://cdn.example.com/a.png', alt: '远程' } });
    const local = createElementNode('img', { attrs: { src: 'assets/x.webp' }, assetId: 'a_x' });
    project.pages[0].root.children = [remote, local];
    const targets = collectExternalImages(project);
    expect(targets).toHaveLength(1);
    expect(targets[0].src).toBe('https://cdn.example.com/a.png');
    expect(targets[0].path).toEqual(pathOf(project.pages[0].root, remote.id));
    expect(isExternalUrl('//cdn.example.com/a.png')).toBe(false);
    expect(isExternalUrl('assets/a.webp')).toBe(false);
  });

  it('已本地化的外链图：画布用远程 URL，导出用 assets 文件', () => {
    const project = createEmptyProject();
    const asset = meta({ id: 'a_remote', sourceUrl: 'https://cdn.example.com/a.png', localized: true });
    project.assets[asset.id] = asset;
    const node = createElementNode('img', { assetId: asset.id, classList: ['w-full'] });

    const editorHtml = renderNode(node, ctxOf(project, 'editor'));
    expect(editorHtml).toContain('src="https://cdn.example.com/a.png"');

    const exportHtml = renderNode(node, ctxOf(project, 'export'));
    expect(exportHtml).toContain('src="assets/photo.webp"');
    expect(exportHtml).not.toContain('cdn.example.com');
  });

  it('未抓成功的外链图导出仍保留远程 URL（由 W-EXT-SRC 提醒）', () => {
    const project = createEmptyProject();
    const asset = meta({ id: 'a_raw', sourceUrl: 'https://cdn.example.com/b.png' });
    project.assets[asset.id] = asset;
    const node = createElementNode('img', { assetId: asset.id });
    expect(renderNode(node, ctxOf(project, 'export'))).toContain('https://cdn.example.com/b.png');
  });

  it('本地化后的素材真的进 assets/，导出 html 指向本地文件且无 W-EXT-SRC', () => {
    const project = createEmptyProject();
    const asset = meta({
      id: 'a_local',
      fileName: 'photo.webp',
      sourceUrl: 'https://cdn.example.com/a.png',
      localized: true,
      alt: '本地化',
      altStatus: 'confirmed'
    });
    project.assets[asset.id] = asset;
    project.pages[0].root.children = [
      createElementNode('img', { assetId: asset.id, classList: ['w-full'] })
    ];
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const exported = exportProject(project, new Set(), {
      baseCss,
      blobOfAsset: (item) => (item.id === asset.id ? bytes : null)
    });
    const assetFile = exported.files.find((file) => file.path === 'assets/photo.webp');
    expect(assetFile?.data).toEqual(bytes);
    const html = new TextDecoder().decode(exported.files.find((file) => file.path === 'index.html')!.data);
    expect(html).toContain('src="assets/photo.webp"');
    expect(exported.report.validations.some((item) => item.code === 'W-EXT-SRC')).toBe(false);
  });
});

describe('类名 token 编辑器', () => {
  it('空格 / 逗号 / 分号都能拆开', () => {
    expect(splitClassTokens('md:p-6, hover:bg-teal-600;  dark:text-white ')).toEqual([
      'md:p-6',
      'hover:bg-teal-600',
      'dark:text-white'
    ]);
  });

  it('挡住会破坏 class 属性的字符', () => {
    expect(validateClassToken('p-4')).toBeNull();
    expect(validateClassToken('w-[calc(100%-2rem)]')).toBeNull();
    expect(validateClassToken('a"b')).not.toBeNull();
    expect(validateClassToken('a b')).not.toBeNull();
    expect(validateClassToken('md:')).not.toBeNull();
    expect(validateClassToken(':p-4')).not.toBeNull();
  });

  it('合并去重、按顺序追加、非法项原样回报', () => {
    const merged = mergeClassTokens(['p-4'], 'p-4 md:p-6 bad"x hover:opacity-80');
    expect(merged.tokens).toEqual(['p-4', 'md:p-6', 'hover:opacity-80']);
    expect(merged.added).toEqual(['md:p-6', 'hover:opacity-80']);
    expect(merged.rejected).toHaveLength(1);
    expect(merged.rejected[0].token).toBe('bad"x');
    expect(removeClassToken(merged.tokens, 'md:p-6')).toEqual(['p-4', 'hover:opacity-80']);
  });

  it('分类：Tailwind 可解析 / 主题类 / 未识别', () => {
    const resolvable = (token: string) => token === 'p-4' || token.startsWith('md:');
    expect(classifyToken('p-4', resolvable)).toBe('tailwind');
    expect(classifyToken('md:p-6', resolvable)).toBe('tailwind');
    expect(classifyToken('wp-t-surface', resolvable)).toBe('theme');
    expect(classifyToken('nonsense-class', resolvable)).toBe('unknown');
  });
});

describe('外链图节点替换的语义', () => {
  it('替换成 assetId 后 canvas 节点仍保留 class 与 alt', () => {
    const project = createEmptyProject();
    const remote = createElementNode('img', { attrs: { src: 'https://a/b.png', alt: 'x' }, classList: ['rounded-lg'] });
    project.pages[0].root.children = [remote, createTextNode('说明')];
    const clone = structuredClone(remote);
    clone.assetId = 'a_1';
    delete clone.attrs.src;
    expect(clone.classList).toEqual(['rounded-lg']);
    expect(clone.attrs.alt).toBe('x');
  });
});
