/**
 * 增量投影（按子树）+ 子节点索引。
 *
 * 两条性质：
 *
 * 1. **等价**：增量投影出来的 `Project` 必须和 `projectFromDoc` 全量重建**完全一样**，
 *    而且是在一串随机 op（含插入 / 改字段 / 移动 / 删除）之后仍然一样；
 * 2. **真的省**：改一个深层字段时，重建的节点数只和路径长度有关，与文档总量无关。
 *    第 2 条用计数断言，而不是"看起来挺快"——不然以后谁把缓存改坏了都没人发现。
 */
import { describe, expect, it } from 'vitest';
import { CollabDoc, ROOT, type CrdtOp } from '../src/editor/collab/doc';
import { ordAt } from '../src/editor/collab/order';
import { ProjectProjector, projectFromDoc, seedDocFromProject } from '../src/editor/collab/projectSync';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { ElementNode, Node, Project } from '../src/editor/model/types';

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

/** 一条 `section > (p > text) × n` 的扁平工程，方便控制节点数 */
function sampleProject(paragraphs = 3): Project {
  const project = createEmptyProject('投影测试');
  const section = createElementNode('section', { classList: ['grid'] });
  section.children = Array.from({ length: paragraphs }, (_, index) => {
    const paragraph = createElementNode('p', { props: { index: String(index) } });
    paragraph.children = [createTextNode(`段落 ${index}`)];
    return paragraph;
  });
  project.pages[0].root.children = [section];
  return project;
}

/** 把工程里所有节点 id 按树序摊平，随机挑一个 */
function walk(node: Node, out: Node[] = []): Node[] {
  out.push(node);
  if (node.kind === 'element') {
    for (const child of node.children ?? []) walk(child, out);
    for (const list of Object.values(node.slots ?? {})) for (const child of list) walk(child, out);
  }
  return out;
}

describe('子节点索引', () => {
  it('索引化后 childrenOf 仍按 (ord, id) 排序，且墓碑不出现', () => {
    const doc = new CollabDoc('solo');
    const parent = 'p1';
    doc.putNode(parent, { place: { parent: ROOT, slot: 'x', ord: 'V' } });
    for (const id of ['c1', 'c2', 'c3', 'c4']) {
      doc.putNode(id, { place: { parent, slot: 'children', ord: 'V' } }); // 同 ord，靠 id 决胜
    }
    expect(doc.childrenOf(parent, 'children').map((view) => view.id)).toEqual(['c1', 'c2', 'c3', 'c4']);

    doc.deleteNode('c2');
    expect(doc.childrenOf(parent, 'children').map((view) => view.id)).toEqual(['c1', 'c3', 'c4']);

    // 换父之后旧父的数组要立刻少一个
    doc.putNode('c3', { place: { parent: 'p2', slot: 'children', ord: 'V' } });
    expect(doc.childrenOf(parent, 'children').map((view) => view.id)).toEqual(['c1', 'c4']);
    expect(doc.childrenOf('p2', 'children').map((view) => view.id)).toEqual(['c3']);
  });
});

describe('ProjectProjector 增量投影', () => {
  it('一串随机 op 之后，增量结果与全量重建逐字段一致', () => {
    const random = mulberry32(11);
    const project = sampleProject(4);
    const doc = new CollabDoc('a');
    seedDocFromProject(doc, project);
    const projector = new ProjectProjector(doc);
    projector.project(); // 建缓存

    const ids = walk(project.pages[0].root).map((node) => node.id);
    for (let step = 0; step < 40; step += 1) {
      const id = ids[Math.floor(random() * ids.length)];
      const roll = random();
      if (roll < 0.5) {
        doc.putNode(id, { fields: { text: `t${step}` } });
      } else if (roll < 0.75) {
        // 在某个父节点末尾插一个新文本节点
        const order = doc.childrenOf(id, 'children');
        const ord = ordAt(order.map((view) => view.place?.ord ?? 'V'), order.length);
        doc.putNode(`n${step}`, { place: { parent: id, slot: 'children', ord }, fields: { kind: 'text', text: 'x' } });
        ids.push(`n${step}`);
      } else if (roll < 0.9) {
        doc.deleteNode(id);
      } else {
        const view = doc.placeOf(id);
        if (view) doc.putNode(id, { place: { ...view, ord: `${view.ord}V` } });
      }

      const incremental = projector.project();
      expect(incremental).toEqual(projectFromDoc(doc));
    }
  });

  it('只重建变更路径：改一个深层文本，重建节点数远小于总量', () => {
    const project = sampleProject(400); // section + 400 段 + 400 文本
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const projector = new ProjectProjector(doc);
    const first = projector.project();
    const total = projector.stats.rebuilt;
    expect(total).toBeGreaterThan(800);

    const elem = (node: Node): ElementNode => node as ElementNode;
  const textId = elem(elem(elem(elem(first.pages[0].root).children![0]).children![200]).children![0]).id;
    doc.putNode(textId, { fields: { text: '改了一行' } });

    const next = projector.project();
    // 文本 → 段落 → section → 页根 → page：5 个对象，其余 800+ 全部复用
    expect(projector.stats.rebuilt).toBeLessThanOrEqual(6);
    // 400 个段落里只有 1 个脏，其余 399 个整棵子树直接复用（不再往下走文本）
    expect(projector.stats.reused).toBeGreaterThan(390);

    // 未动的兄弟子树必须是同一个对象（结构共享），而不是"看起来相等"
    const before = elem(elem(first.pages[0].root).children![0]).children![0];
    const after = elem(elem(next.pages[0].root).children![0]).children![0];
    expect(after).toBe(before);

    // 改过的那一条必须是新对象，并且值真的变了
    const changed = elem(elem(elem(next.pages[0].root).children![0]).children![200]);
    expect(changed).not.toBe(elem(elem(first.pages[0].root).children![0]).children![200]);
    expect((changed.children![0] as { text: string }).text).toBe('改了一行');
  });

  it('移动 / 删除后，旧父与新父的数组都正确（脏集合包含旧父）', () => {
    const project = sampleProject(3);
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const projector = new ProjectProjector(doc);
    const first = projector.project();
    const section = (first.pages[0].root as ElementNode).children![0] as ElementNode;
    const [a, b, c] = section.children! as ElementNode[];

    const ord = doc.childrenOf(c.id, 'children')[0]?.place?.ord ?? 'V';
    doc.putNode(a.id, { place: { parent: c.id, slot: 'children', ord } });
    let next = projector.project();
    expect(next).toEqual(projectFromDoc(doc));
    const sectionNext = (next.pages[0].root as ElementNode).children![0] as ElementNode;
    expect(sectionNext.children!.map((node) => node.id)).toEqual([b.id, c.id]);
    expect((sectionNext.children![1] as ElementNode).children!.map((node) => node.id)).toContain(a.id);

    doc.deleteNode(b.id);
    next = projector.project();
    expect(next).toEqual(projectFromDoc(doc));
    expect(((next.pages[0].root as ElementNode).children![0] as ElementNode).children!.map((node) => node.id)).toEqual([c.id]);
  });

  it('share: false 时不复用任何对象（给会就地改节点的宿主）', () => {
    const project = sampleProject(2);
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const projector = new ProjectProjector(doc, { share: false });
    const first = projector.project();
    doc.putNode(walk(first.pages[0].root)[1].id, { fields: { text: 'x' } });
    const next = projector.project();
    expect(next.pages[0].root).not.toBe(first.pages[0].root);
    expect((next.pages[0].root as ElementNode).children![0]).not.toBe((first.pages[0].root as ElementNode).children![0]);
    expect(next).toEqual(projectFromDoc(doc));
  });

  it('删除后再投影不会把墓碑节点带回来', () => {
    const project = sampleProject(2);
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, project);
    const projector = new ProjectProjector(doc);
    const first = projector.project();
    const target = walk(first.pages[0].root)[2].id;
    doc.deleteNode(target);
    expect(projectFromDoc(doc)).toEqual(projector.project());
    // 再来一轮无关变更，缓存里的墓碑节点也不能被拼回去
    doc.putMeta('project.name', '改个名字');
    expect(JSON.stringify(projectFromDoc(doc))).toBe(JSON.stringify(projector.project()));
  });
});

describe('op 序列', () => {
  it('meta 变化不需要重建任何节点', () => {
    const doc = new CollabDoc('solo');
    seedDocFromProject(doc, sampleProject(3));
    const projector = new ProjectProjector(doc);
    projector.project();
    const op: CrdtOp = doc.putMeta('project.name', '新名字');
    expect(op.kind).toBe('meta');
    const next = projector.project();
    expect(projector.stats.rebuilt).toBe(0);
    expect(next.name).toBe('新名字');
  });
});