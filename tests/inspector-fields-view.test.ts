/** 检查器字段绑定 View：读 DOM → 算值 → 交宿主写节点 */
import { describe, expect, it } from 'vitest';
import { InspectorFieldsView, type InspectorFieldsHost, type InspectorParamSpec } from '../src/editor/ui/inspectorFields';
import type { ElementNode } from '../src/editor/model/types';

function makeNode(over: Partial<ElementNode> = {}): ElementNode {
  return {
    kind: 'element',
    id: 'n1',
    tag: 'div',
    attrs: {},
    children: [],
    ...over
  } as ElementNode;
}

function makeHost(root: HTMLElement, over: Partial<InspectorFieldsHost> = {}, base: ElementNode = makeNode()) {
  const log: string[] = [];
  /** 记录每次 updateNode 的实际变更结果 */
  const applied: ElementNode[] = [];
  const host: InspectorFieldsHost = {
    inspector: () => root,
    breakpointIds: () => ['desktop', 'tablet', 'mobile'],
    updateNode: (nodeId, mutate) => {
      const clone = { ...base, id: nodeId, attrs: { ...base.attrs } } as ElementNode;
      mutate(clone);
      applied.push(clone);
      log.push(`update:${nodeId}`);
    },
    previewProp: (nodeId, key, value) => log.push(`preview:${nodeId}:${key}:${JSON.stringify(value)}`),
    insertFragment: (fragmentId, containerId) => log.push(`frag:${fragmentId}@${containerId}`),
    openImageReplaceDialog: (nodeId) => log.push(`replace:${nodeId}`),
    openSaveFragmentDialog: (nodeId) => log.push(`save:${nodeId}`),
    imageTarget: () => null,
    assetById: () => null,
    patchedAsset: (id) => log.push(`asset:${id}`),
    setImageSrc: (nodeId, src) => log.push(`src:${nodeId}:${src}`),
    rerender: () => log.push('rerender'),
    ...over
  };
  return { host, log, applied };
}

const FIELDS = `
  <input type="checkbox" data-hidden="mobile">
  <input type="checkbox" data-hidden="desktop">
  <input data-prop="title">
  <input data-prop="count" value="7">
  <select data-anim="preset"><option value="fade">fade</option></select>
  <input data-anim="delayMs" value="1234">
  <select data-intent="padding"><option value="">无</option><option value="md">md</option></select>
  <input type="color" data-intent-color="background" value="#ff0000">
  <button data-swatch="#00ff00"></button>
  <button data-deinteracted-snippet="s1"></button>
  <button data-deinteracted-dismiss></button>
  <button data-action="replace-image"></button>
  <button data-action="save-fragment"></button>
`;

function setup(
  over: Partial<InspectorFieldsHost> = {},
  params: InspectorParamSpec[] = [],
  node: ElementNode = makeNode()
) {
  const root = document.createElement('div');
  root.innerHTML = FIELDS;
  document.body.append(root);
  const h = makeHost(root, over, node);
  const view = new InspectorFieldsView(h.host);
  view.bind(node, params);
  return { ...h, view, root };
}

describe('InspectorFieldsView', () => {
  it('勾选断点时按设备表顺序重排 hidden', () => {
    const { applied, root, view } = setup();
    const mobile = root.querySelector<HTMLInputElement>('[data-hidden="mobile"]')!;
    mobile.checked = true;
    mobile.dispatchEvent(new Event('change'));
    root.querySelector<HTMLInputElement>('[data-hidden="desktop"]')!.checked = true;
    root.querySelector<HTMLInputElement>('[data-hidden="desktop"]')!.dispatchEvent(new Event('change'));

    expect(applied[0].hidden).toEqual(['mobile']);
    expect(applied[1].hidden).toEqual(['desktop']);
    view.dispose();
  });

  it('取消所有断点后删掉 hidden 字段（不留空数组）', () => {
    const { applied, root, view } = setup();
    const desktop = root.querySelector<HTMLInputElement>('[data-hidden="desktop"]')!;
    desktop.checked = false;
    desktop.dispatchEvent(new Event('change'));
    expect(applied[0].hidden).toBeUndefined();
    view.dispose();
  });

  it('参数输入：input 走即时预览，change 走可撤销提交', () => {
    const { log, applied, root, view } = setup({}, [
      { key: 'title' },
      { key: 'count', type: 'number' }
    ]);
    const title = root.querySelector<HTMLInputElement>('[data-prop="title"]')!;
    title.value = '你好';
    title.dispatchEvent(new Event('input'));
    title.dispatchEvent(new Event('change'));

    const count = root.querySelector<HTMLInputElement>('[data-prop="count"]')!;
    count.dispatchEvent(new Event('change'));

    expect(log).toEqual([
      'preview:n1:title:"你好"',
      'update:n1',
      'update:n1'
    ]);
    expect(applied[0].props).toEqual({ title: '你好' });
    expect(applied[1].props).toEqual({ count: 7 }); // number 类型按数字写
    view.dispose();
  });

  it('动画：preset 空值清空 anim；delayMs 量化到 50ms 并夹在 0~2000', () => {
    // 动画字段只在节点已有 anim 时渲染（模板侧约束），夹具照此构造
    const { applied, root, view } = setup({}, [], makeNode({
      anim: { preset: 'fade-in', trigger: 'load', easing: 'ease-out', once: false, delayMs: 0, durationMs: 300 }
    }));
    const preset = root.querySelector<HTMLSelectElement>('[data-anim="preset"]')!;
    preset.value = '';
    preset.dispatchEvent(new Event('change'));

    const delay = root.querySelector<HTMLInputElement>('[data-anim="delayMs"]')!;
    delay.value = '5000';
    delay.dispatchEvent(new Event('change'));

    expect(applied[0].anim).toBeNull();
    expect(applied[1].anim?.delayMs).toBe(2000);
    view.dispose();
  });

  it('间距意图：选空值把键删掉，选值写进 intent', () => {
    const { applied, root, view } = setup();
    const select = root.querySelector<HTMLSelectElement>('[data-intent="padding"]')!;
    select.value = 'md';
    select.dispatchEvent(new Event('change'));
    select.value = '';
    select.dispatchEvent(new Event('change'));

    expect(applied[0].intent).toEqual({ padding: 'md' });
    expect(applied[1].intent).toEqual({});
    view.dispose();
  });

  it('背景色写入结构化 intent，色板点击改文字色', () => {
    const { applied, root, view } = setup();
    root.querySelector<HTMLInputElement>('[data-intent-color="background"]')!.dispatchEvent(new Event('change'));
    root.querySelector<HTMLElement>('[data-swatch]')!.click();

    expect(applied[0].intent?.background).toEqual({ type: 'color', value: '#ff0000' });
    expect(applied[1].intent?.textColor).toBe('#00ff00');
    view.dispose();
  });

  it('降级提示条：补片段 / 消提示', () => {
    const { log, applied, root, view } = setup();
    root.querySelector<HTMLElement>('[data-deinteracted-snippet]')!.click();
    root.querySelector<HTMLElement>('[data-deinteracted-dismiss]')!.click();

    expect(log).toEqual(['frag:s1@n1', 'update:n1']);
    expect(applied[0].deinteracted).toBeUndefined();
    view.dispose();
  });

  it('图片与片段动作按钮转成对话框意图', () => {
    const { log, root, view } = setup();
    root.querySelector<HTMLElement>('[data-action="replace-image"]')!.click();
    root.querySelector<HTMLElement>('[data-action="save-fragment"]')!.click();
    expect(log).toEqual(['replace:n1', 'save:n1']);
    view.dispose();
  });

  it('非图片节点不绑定图片区（不会误开文件选择）', () => {
    const { log, view } = setup({ imageTarget: () => null });
    expect(log).toEqual([]);
    view.dispose();
  });

  it('重复 bind 不累积监听', () => {
    const { log, root, view } = setup();
    view.bind(makeNode(), []);
    root.querySelector<HTMLElement>('[data-action="replace-image"]')!.click();
    expect(log.filter((entry) => entry.startsWith('replace:'))).toEqual(['replace:n1']);
    view.dispose();
  });

  it('dispose 后字段不再响应', () => {
    const { log, root, view } = setup();
    view.dispose();
    root.querySelector<HTMLElement>('[data-action="replace-image"]')!.click();
    expect(log).toEqual([]);
  });
});
