/**
 * 对外 API 快照。
 *
 * 目的不是「测行为」，而是**冻结公开面**：`src/lib/index.ts` 少一个导出、多一个导出、
 * 或者某个类型从 type-only 变成值导出，这里都会红。
 *
 * 更新方式：确认改动是有意为之 → `npx vitest run tests/api-surface.test.ts -u`，
 * 并在 CHANGELOG 里按「新增 / 破坏」分类记一笔。
 */
import { describe, expect, it } from 'vitest';
import * as lib from '../src/lib/index';

describe('public API', () => {
  it('值导出与快照一致（新增或删除都要显式确认）', () => {
    const exported = Object.keys(lib).sort();
    expect(exported).toMatchSnapshot();
  });

  it('入口必备能力都在', () => {
    // 少了任何一个都意味着宿主得自己找替代方案，属于破坏性变更
    for (const name of [
      'createEditor',
      'mountEditor',
      'EditorApp',
      'createEditorController',
      'applyTheme',
      'resetTheme',
      'readTheme',
      'tokensToCss',
      'isSupported',
      'getSupportReport',
      'assertSupported',
      'VERSION',
      'NodeFactory',
      'walkNodes',
      'sanitizeElementInPlace'
    ]) {
      expect(lib, name).toHaveProperty(name);
    }
  });

  it('不泄露内部管理器（UI / dnd / 存储实现）', () => {
    const leaked = Object.keys(lib).filter((key) =>
      /^(CanvasView|RailView|DragController|ModalManager|ProjectStore|EditorShell|Header)$/.test(key)
    );
    expect(leaked).toEqual([]);
  });

  it('VERSION 是构建期注入的字符串', () => {
    expect(typeof lib.VERSION).toBe('string');
    expect(lib.VERSION.length).toBeGreaterThan(0);
  });
});

/**
 * 子入口 `@demon1110/webpager/collab`：CRDT 内核约 17KB，只有真用协作的宿主才该下载。
 * 这两条一起锁住「在哪边」，任何一侧挪动都会红。
 */
describe('collab 子入口', () => {
  const CRDT_SURFACE = [
    'CrdtSync',
    'CollabDoc',
    'ROOT',
    'createLocalCrdtTransport',
    'ordBetween',
    'ordAt',
    'compareSiblings',
    'seedDocFromProject',
    'projectFromDoc',
    'fieldsOfNode',
    'opsFromPatch',
    'opsFromCommand',
    'stampNewer'
  ];

  it('协作符号只在子入口，不在主包', async () => {
    const collab = await import('../src/lib/collab');
    for (const name of CRDT_SURFACE) {
      expect(collab, name).toHaveProperty(name);
      // 主包多一个就是在给不用协作的宿主加字节
      expect(lib, name).not.toHaveProperty(name);
    }
  });

  it('子入口导出与快照一致', async () => {
    const collab = await import('../src/lib/collab');
    expect(Object.keys(collab).sort()).toMatchSnapshot();
  });
});

/**
 * 子入口 `@demon1110/webpager/ai`：生成管线只服务接 AI 的宿主，
 * 和协作一样不该压在主包上。这两条锁住「在哪边」。
 */
describe('ai 子入口', () => {
  const AI_SURFACE = [
    'generateHtml',
    'fragmentFromAiHtml',
    'createFetchTransport',
    'streamAiText',
    'AiTransportError',
    'buildSystemPrompt',
    'buildUserMessage',
    'classVocabulary',
    'estimateTokens',
    'DEFAULT_AI_LIMITS'
  ];

  it('生成能力只在子入口，不在主包', async () => {
    const ai = await import('../src/lib/ai');
    for (const name of AI_SURFACE) {
      expect(ai, name).toHaveProperty(name);
      expect(lib, name).not.toHaveProperty(name);
    }
  });

  it('子入口导出与快照一致', async () => {
    const ai = await import('../src/lib/ai');
    expect(Object.keys(ai).sort()).toMatchSnapshot();
  });
});

/**
 * 子入口 `@demon1110/webpager/plugins`：插件集合（含 Iconify 客户端与面板）
 * 只服务要装插件的宿主，同样不该压在主包上。
 */
describe('plugins 子入口', () => {
  const PLUGIN_SURFACE = ['plugins', 'iconsPlugin', 'layersPlugin', 'notesPlugin', 'statsPlugin'];

  it('插件只在子入口，不在主包', async () => {
    const plugins = await import('../src/lib/plugins');
    for (const name of PLUGIN_SURFACE) {
      expect(plugins, name).toHaveProperty(name);
      expect(lib, name).not.toHaveProperty(name);
    }
  });

  it('集合的键就是插件 id，且与具名导出指向同一个对象', async () => {
    const entry = await import('../src/lib/plugins');
    expect(Object.keys(entry.plugins).sort()).toEqual(['elements', 'icons', 'layers', 'notes', 'stats']);
    expect(entry.plugins.elements).toBe(entry.elementsPlugin);
    expect(entry.plugins.icons).toBe(entry.iconsPlugin);
    expect(entry.plugins.layers).toBe(entry.layersPlugin);
    expect(entry.plugins.notes).toBe(entry.notesPlugin);
    expect(entry.plugins.stats).toBe(entry.statsPlugin);
  });

  it('子入口导出与快照一致', async () => {
    const plugins = await import('../src/lib/plugins');
    expect(Object.keys(plugins).sort()).toMatchSnapshot();
  });
});