/**
 * 样式规则化 + 页面自定义样式集（第 ⑭ 项）。
 * 覆盖：选择器校验 / decls 解析 / 规则增删改 / 页面优先合并 / 导出产物 / 撤销 / 导入校验。
 */
import { describe, expect, it } from 'vitest';
import { applyCommand, undoCommand, type Command } from '../src/editor/commands/patch';
import { exportProject } from '../src/editor/export/exportProject';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import {
    declsToText,
    genericRulesCss,
    isValidSelector,
    nodeIdOfSelector,
    nodeRuleDeclMap,
    nodeRuleDecls,
    nodeSelectorOf,
    parseDecls,
    removeRule,
    rulesToCss,
    ruleValueOf,
    setDecl,
    type StyleRule
} from '../src/editor/model/styleSheet';
import { importProject, serializeProject } from '../src/editor/storage/projectIO';
import { baseCss } from '../src/editor/styles/base';

const heading: StyleRule = { id: 'r_h', selector: '.wp-n-n_h1', decls: { color: '#111111' } };

describe('选择器与声明校验', () => {
  it('接受常规选择器，拒绝注入型字符', () => {
    for (const ok of ['.wp-n-n_abc', '.hero', 'section > h1', '[data-x="1"]', '.a:hover']) expect(isValidSelector(ok)).toBe(true);
    for (const bad of ['', '  ', '}', 'body{', '.a;color:red', '<script', '@media print', 'a\nb', 'x'.repeat(201)]) {
      expect(isValidSelector(bad)).toBe(false);
    }
  });

  it('节点选择器与 nodeId 可互相反推，非节点选择器返回 null', () => {
    const selector = nodeSelectorOf('n_abc');
    expect(selector).toBe('.wp-n-n_abc');
    expect(nodeIdOfSelector(selector)).toBe('n_abc');
    expect(nodeIdOfSelector('.hero')).toBeNull();
  });

  it('parseDecls 解析合法声明，非法属性 / 值抛中文错误', () => {
    expect(parseDecls('color: #fff;\nfont-size: 2rem')).toEqual({ color: '#fff', 'font-size': '2rem' });
    expect(() => parseDecls('color #fff')).toThrow(/缺少冒号/);
    expect(() => parseDecls('unknown-prop: 1px')).toThrow(/白名单/);
    expect(() => parseDecls('color: javascript:alert(1)')).toThrow(/合法值/);
  });

  it('declsToText / rulesToCss 输出稳定字节', () => {
    expect(declsToText({ color: '#111' })).toBe('color: #111;');
    const css = rulesToCss([{ ...heading, selector: '.b' }, { ...heading, selector: '.a' }]);
    expect(css).toBe('.a {\n  color: #111111;\n}\n.b {\n  color: #111111;\n}');
  });
});

describe('规则集合的增删改', () => {
  it('setDecl 新建 / 覆盖 / 删到空自动移除规则，且不改原数组', () => {
    const base: StyleRule[] = [];
    const added = setDecl(base, '.hero', 'color', '#fff');
    expect(added).toHaveLength(1);
    expect(added[0].decls).toEqual({ color: '#fff' });
    expect(base).toHaveLength(0);

    const updated = setDecl(added, '.hero', 'color', '#000');
    expect(updated[0].decls.color).toBe('#000');
    expect(updated).toHaveLength(1);

    const removed = setDecl(updated, '.hero', 'color', null);
    expect(removed).toHaveLength(0);
  });

  it('removeRule 按选择器删除；genericRulesCss 只留非节点规则', () => {
    const rules: StyleRule[] = [
      heading,
      { id: 'r_c', selector: '.card', decls: { 'border-radius': '12px' } }
    ];
    expect(removeRule(rules, '.card')).toHaveLength(1);
    expect(genericRulesCss(rules)).toBe('.card {\n  border-radius: 12px;\n}');
  });

  it('页面规则覆盖全局规则，声明按 global → page 顺序合并', () => {
    const globalRules: StyleRule[] = [
      { id: 'g1', selector: '.wp-n-n_h1', decls: { color: '#999', 'font-size': '1rem' } }
    ];
    const pageRules: StyleRule[] = [{ id: 'p1', selector: '.wp-n-n_h1', decls: { color: '#111' } }];
    expect(nodeRuleDecls(pageRules, globalRules, 'n_h1')).toEqual({ color: '#111', 'font-size': '1rem' });
    expect(ruleValueOf(pageRules, globalRules, 'n_h1', 'font-size')).toBe('1rem');
    expect(ruleValueOf(undefined, undefined, 'n_h1', 'color')).toBeNull();
    expect(nodeRuleDeclMap(pageRules, globalRules).get('n_h1')).toEqual([
      'color: #999;',
      'font-size: 1rem;',
      'color: #111;'
    ]);
  });
});

describe('导出与撤销', () => {
  function seeded() {
    const project = createEmptyProject('样式规则');
    const h1 = createElementNode('h1', { children: [createTextNode('标题')] });
    project.pages[0].root.children = [h1];
    return { project, h1, pageId: project.pages[0].id };
  }

  it('全局规则进 site.css，本页通用规则单独出 css/pages/<id>.css 并只挂该页', () => {
    const { project, h1, pageId } = seeded();
    project.globalStyles = [{ id: 'g', selector: '.badge', decls: { color: '#0f766e' } }];
    project.pages[0].styles = [
      { id: 'p', selector: '.hero', decls: { padding: '96px 24px' } },
      { id: 'n', selector: nodeSelectorOf(h1.id), decls: { 'font-size': '2rem' } }
    ];

    const result = exportProject(project, new Set(), { baseCss, motionJs: 'void 0;' });
    const read = (path: string) => {
      const file = result.files.find((entry) => entry.path === path);
      return file ? new TextDecoder().decode(file.data) : '';
    };
    const siteCss = read('css/site.css');
    const pageCss = read(`css/pages/${pageId}.css`);
    const html = read('index.html');

    expect(siteCss).toContain('.badge {');
    expect(pageCss).toContain('.hero {');
    expect(pageCss).not.toContain('.wp-n-');
    expect(html).toContain(`css/pages/${pageId}.css`);
    // 节点规则折进覆盖类，和意图 / 内联同一条出口
    expect(siteCss).toContain(nodeSelectorOf(h1.id));
    expect(siteCss).toContain('font-size: 2rem;');
  });

  it('op=styles 的 patch 正向写规则、撤销换回原快照', () => {
    const { project, pageId } = seeded();
    const command: Command = {
      id: 'c1',
      label: '编辑样式集',
      patches: [
        {
          op: 'styles',
          path: [],
          stylesBefore: { page: [], global: [] },
          stylesAfter: { page: [heading], global: [] }
        }
      ]
    };
    const { project: next, inverse } = applyCommand(project, command, pageId);
    expect(next.pages[0].styles).toHaveLength(1);
    const rolled = undoCommand(next, inverse, pageId);
    expect(rolled.pages[0].styles).toBeUndefined();
  });
});

describe('工程导入的样式集校验', () => {
  it('合法工程可往返；非法选择器 / 未白名单属性被拒绝', () => {
    const project = createEmptyProject('校验');
    project.pages[0].styles = [heading];
    expect(importProject(serializeProject(project))).toMatchObject({ ok: true });

    const injected = structuredClone(project);
    injected.pages[0].styles = [{ id: 'x', selector: '} body{background:url(x)', decls: { color: '#000' } }];
    const r1 = importProject(JSON.stringify(injected));
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.code).toBe('E-STYLES');

    const unknownProp = structuredClone(project);
    unknownProp.globalStyles = [{ id: 'y', selector: '.a', decls: { 'background-image': 'url(javascript:1)' } }];
    const r2 = importProject(JSON.stringify(unknownProp));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.code).toBe('E-STYLES');
  });
});
