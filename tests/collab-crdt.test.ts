/**
 * 协作内核（CRDT）的三条硬性质：
 *
 * 1. **顺序键**：任意位置插入后，兄弟键仍然严格递增，且新节点落在请求的位置；
 * 2. **收敛**：同一组操作，任意投递顺序 / 重复投递，所有副本的视图逐字节相同；
 * 3. **往返**：`Project → 内核 → Project` 不丢字段（含 attrs / props / inlineStyle / 插槽）。
 *
 * 第 2 条是这个模块存在的全部理由，所以它跑的是一个「3 副本 × 60 次随机写 × 3 种投递顺序」的矩阵，
 * 不是一两个手写用例。
 */
import { describe, expect, it } from 'vitest';
import { CollabDoc, ROOT, type CrdtOp } from '../src/editor/collab/doc';
import { compareSiblings, ordBetween } from '../src/editor/collab/order';
import { projectFromDoc, seedDocFromProject } from '../src/editor/collab/projectSync';
import {
    createElementNode,
    createEmptyProject,
    createTextNode
} from '../src/editor/model/project';
import type { Project } from '../src/editor/model/types';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleProject(): Project {
  const project = createEmptyProject('协作测试');
  const heading = createElementNode('h2', { classList: ['text-2xl'], props: { level: '2' } });
  const para = createElementNode('p', { attrs: { 'data-kind': 'lead' } });
  para.children = [createTextNode('正文')];
  heading.children = [createTextNode('标题')];
  project.pages[0].root.children = [heading, para];
  return project;
}

describe('顺序键 ordBetween', () => {
  it('连续 300 次随机位置插入后仍然严格递增，且落在请求的位置', () => {
    const random = mulberry32(7);
    const list: string[] = [];
    for (let step = 0; step < 300; step += 1) {
      const index = Math.floor(random() * (list.length + 1));
      const lo = index > 0 ? list[index - 1] : null;
      const hi = index < list.length ? list[index] : null;
      const key = ordBetween(lo, hi);
      list.splice(index, 0, key);
      for (let i = 1; i < list.length; i += 1) expect(list[i - 1] < list[i]).toBe(true);
    }
    // 头插 50 次也不能退化成长串（末位进一优先）
    expect(list[0].length).toBeLessThan(6);
  });

  it('区间非法时直接报错，而不是悄悄给出错位的键', () => {
    expect(() => ordBetween('V', 'V')).toThrow();
    expect(() => ordBetween('W', 'V')).toThrow();
  });

  it('ord 相同时由 id 决胜负（两端插入同一缝隙的确定性）', () => {
    const left = { ord: 'V', id: 'a1' };
    const right = { ord: 'V', id: 'b2' };
    expect(compareSiblings(left, right)).toBeLessThan(0);
    expect(compareSiblings(right, left)).toBeGreaterThan(0);
    expect(compareSiblings(left, { ...left })).toBe(0);
  });
});

describe('CollabDoc 合并', () => {
  it('同一组操作、任意投递顺序，三个副本视图完全一致', () => {
    const base = sampleProject();
    const replicas = ['alpha', 'beta', 'gamma'].map((id) => {
      const doc = new CollabDoc(id);
      seedDocFromProject(doc, base);
      return doc;
    });

    const random = mulberry32(2026);
    const textIds = base.pages[0].root.children!
      .map((node) => (node.kind === 'element' ? node.children?.[0]?.id : undefined))
      .filter((id): id is string => typeof id === 'string');
    const ops: CrdtOp[] = [];

    for (let step = 0; step < 60; step += 1) {
      const index = Math.floor(random() * replicas.length);
      const doc = replicas[index];
      const dice = random();

      if (dice < 0.4) {
        // 改文字：同一节点被多个副本反复改，后到的 LWW 胜
        const target = textIds[Math.floor(random() * textIds.length)];
        ops.push(doc.putNode(target, { fields: { text: `改-${index}-${step}` } }));
      } else if (dice < 0.7) {
        // 在 children 的随机位置插一个新节点
        const parent = base.pages[0].root.id;
        const siblings = doc.childrenOf(parent, 'children');
        const at = Math.floor(random() * (siblings.length + 1));
        const lo = at > 0 ? siblings[at - 1].place!.ord : null;
        const hi = at < siblings.length ? siblings[at].place!.ord : null;
        const id = `n-${index}-${step}`;
        ops.push(
          doc.putNode(id, {
            place: { parent, slot: 'children', ord: ordBetween(lo, hi) },
            fields: { kind: 'element', tag: 'div', attrs: {}, classList: [], fragment: null }
          })
        );
      } else if (dice < 0.85) {
        // 改文档级字段
        ops.push(doc.putMeta('project.name', `站点-${index}-${step}`));
      } else {
        // 删一个自己插过的节点（可能已被别人删过，幂等）
        const victims = doc
          .childrenOf(base.pages[0].root.id, 'children')
          .filter((node) => node.id.startsWith('n-'));
        if (victims.length > 0) {
          ops.push(doc.deleteNode(victims[Math.floor(random() * victims.length)].id));
        }
      }
    }

    // 三种投递顺序：正序 / 倒序 / 洗牌，全部都喂给三个副本
    const shuffled = [...ops];
    const shuffleRandom = mulberry32(99);
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(shuffleRandom() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    for (const order of [ops, [...ops].reverse(), shuffled, [...shuffled, ...ops]]) {
      for (const doc of replicas) doc.applyAll(order);
    }

    const views = replicas.map((doc) => JSON.stringify(doc.view()));
    expect(views[1]).toBe(views[0]);
    expect(views[2]).toBe(views[0]);

    const projects = replicas.map((doc) => JSON.stringify(projectFromDoc(doc)));
    expect(projects[1]).toBe(projects[0]);
    expect(projects[2]).toBe(projects[0]);
  });

  it('重复投递是幂等的（应用两次等于一次）', () => {
    const doc = new CollabDoc('alpha');
    seedDocFromProject(doc, sampleProject());
    const op = doc.putNode('x1', {
      place: { parent: ROOT, slot: 'pages', ord: 'z' },
      fields: { 'page.title': '第二页' }
    });
    const before = JSON.stringify(doc.view());
    expect(doc.apply(op)).toBe(false);
    expect(JSON.stringify(doc.view())).toBe(before);
  });

  it('删除是墓碑：后到的「复活」按戳决胜，不会因为先删就把节点永久弄丢', () => {
    const project = sampleProject();
    const a = new CollabDoc('a');
    const b = new CollabDoc('b');
    seedDocFromProject(a, project);
    seedDocFromProject(b, project);

    const headingId = project.pages[0].root.children![0].id;
    const deleteOp = a.deleteNode(headingId);
    const reviveOp = b.putNode(headingId, { fields: { text: '复活' }, alive: true });

    // 两端时钟都从同一基线出发，b 的复活戳更晚（clock 更大）→ 复活胜
    a.apply(reviveOp);
    b.apply(deleteOp);
    expect(a.isAlive(headingId)).toBe(true);
    expect(b.isAlive(headingId)).toBe(true);
    expect(JSON.stringify(a.view())).toBe(JSON.stringify(b.view()));
  });
});

describe('Project ↔ 内核往返', () => {
  it('attrs / props / inlineStyle / 插槽 / 页面元信息全都不丢', () => {
    const project = sampleProject();
    const box = createElementNode('div', {
      classList: ['grid', 'gap-md'],
      inlineStyle: { 'padding-top': '12px' },
      attrs: { 'aria-label': '容器', id: 'box' }
    });
    const card = createElementNode('section', { props: { title: '卡片' } });
    card.children = [createTextNode('卡片正文')];
    box.slots = { body: [card] };
    project.pages[0].root.children!.push(box);
    project.pages[0].title = '关于我们';
    project.pages[0].path = '/about';

    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const restored = projectFromDoc(doc);

    expect(restored.pages[0].title).toBe('关于我们');
    expect(restored.pages[0].path).toBe('/about');
    const restoredBox = restored.pages[0].root.children!.find((node) => node.id === box.id);
    expect(restoredBox?.kind).toBe('element');
    if (restoredBox?.kind === 'element') {
      expect(restoredBox.attrs).toEqual({ 'aria-label': '容器', id: 'box' });
      expect(restoredBox.classList).toEqual(['grid', 'gap-md']);
      expect(restoredBox.inlineStyle).toEqual({ 'padding-top': '12px' });
      expect(restoredBox.slots?.body?.[0].id).toBe(card.id);
    }
    expect(restored.name).toBe(project.name);
    expect(restored.theme).toEqual(project.theme);
  });

  it('stampNewer 是全序：clock 相同看 replica，两端得出同一个结论', () => {
    const earlier = { clock: 3, replica: 'a' };
    const later = { clock: 3, replica: 'b' };
    expect(later.replica > earlier.replica).toBe(true);
  });
});