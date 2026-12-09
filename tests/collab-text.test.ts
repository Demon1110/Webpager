/**
 * 字符级文本合并（RGA）与文本投影。
 *
 * 关键点：
 * 1. 两人在同一段落各敲一个字，两边的字都要保留（旧的字段级 LWW 是整段覆盖）；
 * 2. 本地编辑器只给「最终字符串」，所以 `diff` 要算出最小字符 delta，不能被当成整段重写；
 * 3. 两端各自建种子必须产出同一批字符 id，否则合并会重复一遍文本；
 * 4. 投影出来的文字与内核一致——`textOf` 有字符寄存器就以它为准。
 */
import { describe, expect, it } from 'vitest';
import { CollabDoc } from '../src/editor/collab/doc';
import { TextRegister } from '../src/editor/collab/text';
import { projectFromDoc, seedDocFromProject } from '../src/editor/collab/projectSync';
import { createElementNode, createEmptyProject, createTextNode } from '../src/editor/model/project';
import type { Node, Project } from '../src/editor/model/types';

function twoReplicas(): { alice: CollabDoc; bob: CollabDoc; project: Project; textId: string } {
  const project = createEmptyProject('文本合并');
  const para = createElementNode('p');
  const text = createTextNode('协作正文');
  para.children = [text];
  project.pages[0].root.children = [para];
  const alice = new CollabDoc('alice');
  const bob = new CollabDoc('bob');
  seedDocFromProject(alice, project);
  seedDocFromProject(bob, project);
  return { alice, bob, project, textId: text.id };
}

function textNodeOf(project: Project): string {
  const para = project.pages[0].root.children?.[0] as Node & { children?: Node[] };
  const text = para.children?.[0] as { text?: string };
  return String(text?.text ?? '');
}

describe('TextRegister（字符寄存器）', () => {
  it('种子按「节点 id + 下标」生成，两端各自建种子得到同一批 id', () => {
    const left = TextRegister.seeded('t1', '你好');
    const right = TextRegister.seeded('t1', '你好');
    expect(left.text()).toBe('你好');
    expect(left.snapshot().chars.map((char) => char.id)).toEqual(right.snapshot().chars.map((char) => char.id));
  });

  it('种子幂等：重复 seed 不会把文字插两遍', () => {
    const register = TextRegister.seeded('t1', 'abc');
    register.seed('t1', 'abc');
    expect(register.text()).toBe('abc');
  });

  it('diff 只产出最小改动：中间的替换是「删 + 插」，不重写整段', () => {
    const register = TextRegister.seeded('t1', 'abcdef');
    let clock = 0;
    const delta = register.diff('abXYef', () => ({ clock: (clock += 1), replica: 'alice' }));
    expect(delta.deletes).toEqual(['t1#2', 't1#3']);
    expect(delta.inserts.map((char) => char.ch).join('')).toBe('XY');
    register.apply(delta);
    expect(register.text()).toBe('abXYef');
  });

  it('同一位置的并发插入两边都保留，且两端顺序一致', () => {
    const alice = TextRegister.seeded('t1', 'ac');
    const bob = TextRegister.seeded('t1', 'ac');
    // 两人都在 'a' 后面插 'b'
    const fromAlice = alice.diff('abc', () => ({ clock: 5, replica: 'alice' }));
    const fromBob = bob.diff('aBc', () => ({ clock: 7, replica: 'bob' }));
    alice.apply(fromAlice);
    bob.apply(fromBob);
    alice.apply(fromBob);
    bob.apply(fromAlice);
    expect(alice.text()).toBe(bob.text());
    expect(alice.text()).toHaveLength(4);
    expect(alice.text().startsWith('a')).toBe(true);
    expect(alice.text().endsWith('c')).toBe(true);
    // 两个插入都在 'a' 后面、'c' 前面
    expect(alice.text().slice(1, 3).toLowerCase()).toBe('bb');
  });

  it('先到的删除对后到的插入也生效（墓碑早于插入）', () => {
    const register = new TextRegister();
    register.apply({ deletes: ['x1'] });
    register.apply({ inserts: [{ id: 'x1', ch: 'q', after: null, clock: 1, replica: 'bob', seq: 0 }] });
    expect(register.text()).toBe('');
  });
});

describe('CollabDoc.setText', () => {
  it('第一次编辑从既有字段文字种种子，并只产生字符级 delta', () => {
    const { alice, textId } = twoReplicas();
    const op = alice.setText(textId, '协作正文！');
    expect(op?.kind).toBe('text');
    expect(op?.kind === 'text' ? op.inserts?.map((char) => char.ch).join('') : '').toBe('！');
    expect(alice.textOf(textId)).toBe('协作正文！');
  });

  it('文字没变时不产生操作（调用方不用广播空消息）', () => {
    const { alice, textId } = twoReplicas();
    alice.setText(textId, '协作正文');
    expect(alice.setText(textId, '协作正文')).toBeNull();
  });

  it('两端各改一处，同步后两处都在，不互相覆盖', () => {
    const { alice, bob, textId, project } = twoReplicas();
    const aliceOp = alice.setText(textId, '协作正文：左');
    const bobOp = bob.setText(textId, '右：协作正文');
    expect(aliceOp && bobOp).toBeTruthy();
    alice.applyAll([bobOp!]);
    bob.applyAll([aliceOp!]);
    expect(alice.textOf(textId)).toBe(bob.textOf(textId));
    const merged = alice.textOf(textId)!;
    expect(merged).toContain('左');
    expect(merged).toContain('右');
    // 投影出的工程也要是合并后的文字（不是某一边的旧值）
    expect(textNodeOf(projectFromDoc(alice))).toBe(merged);
    expect(project.pages[0].root.children?.length).toBe(1);
  });

  it('全量状态把字符带过去：新端接入不会重新种一遍导致文字重复', () => {
    const { alice, textId } = twoReplicas();
    alice.setText(textId, '协作正文＋新增');
    const fresh = new CollabDoc('carol');
    fresh.importState(alice.exportState());
    expect(fresh.textOf(textId)).toBe(alice.textOf(textId));
    // 再基于同一状态各自编辑，仍然收敛
    const freshOp = fresh.setText(textId, '协作正文＋新增！');
    const aliceOp = alice.setText(textId, '？协作正文＋新增');
    expect(freshOp && aliceOp).toBeTruthy();
    alice.applyAll([freshOp!]);
    fresh.applyAll([aliceOp!]);
    expect(alice.textOf(textId)).toBe(fresh.textOf(textId));
  });
});