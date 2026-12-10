/** 文件导入 View：三组 input 的接线与成败反馈 */
import { describe, expect, it, vi } from 'vitest';
import { FileIntakeView, type FileIntakeHost } from '../src/editor/ui/fileIntakes';

function makeHost(over: Partial<FileIntakeHost> = {}) {
  const log: string[] = [];
  const host: FileIntakeHost = {
    t: (p, params) => (params ? `${p}|${JSON.stringify(params)}` : p),
    toast: (m) => log.push(`toast:${m}`),
    drawer: (title, items) => log.push(`drawer:${title}:${items.map((i) => i.title).join(',')}`),
    loadProject: () => ({ ok: true, migrated: 0 }),
    addAsset: async () => ({ id: 'a1', deduped: false }),
    takeImageTarget: () => null,
    replaceImage: (node, asset) => log.push(`replace:${node}:${asset}`),
    insertAsset: (asset) => log.push(`insert:${asset}`),
    closeDialog: () => log.push('close'),
    assetsChanged: () => log.push('changed'),
    ...over
  };
  return { host, log };
}

function makeRoot(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `
    <input id="wp-file-json" type="file">
    <input id="wp-file-image" type="file">
    <input id="wp-file-asset" type="file" multiple>`;
  document.body.append(root);
  return root;
}

/** jsdom 不给 input.files 赋值入口，这里直接改属性 */
function pick(input: HTMLInputElement, files: File[]): void {
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
}

function svgFile(name = 'pic.svg'): File {
  return new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], name, { type: 'image/svg+xml' });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('FileIntakeView', () => {
  it('工程 JSON 导入成功后按迁移数量给文案', async () => {
    const root = makeRoot();
    const seen: string[] = [];
    const { host, log } = makeHost({
      loadProject: (raw) => {
        seen.push(raw);
        return { ok: true, migrated: 2 };
      }
    });
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-json')!, [
      new File(['{"name":"x"}'], 'p.json', { type: 'application/json' })
    ]);
    await flush();

    expect(seen[0]).toContain('"name":"x"');
    expect(log[0]).toContain('工程已导入，{count} 个旧片段实例已展开为可编辑节点');
    expect(log[0]).toContain('"count":2');
  });

  it('受限模式拒绝时弹专用抽屉', async () => {
    const root = makeRoot();
    const { host, log } = makeHost({
      loadProject: () => ({ ok: false, code: 'E-RESTRICTED', message: 'x' })
    });
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-json')!, [new File(['{}'], 'p.json')]);
    await flush();

    expect(log).toEqual(['drawer:导入被拒绝:restricted']);
  });

  it('其它校验失败弹「导入失败」并带错误码', async () => {
    const root = makeRoot();
    const { host, log } = makeHost({
      loadProject: () => ({ ok: false, code: 'E-JSON', message: '坏 JSON' })
    });
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-json')!, [new File(['{}'], 'p.json')]);
    await flush();

    expect(log).toEqual(['drawer:导入失败:E-JSON']);
  });

  it('单图无替换目标：加入素材并插入画布', async () => {
    const root = makeRoot();
    const { host, log } = makeHost();
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-image')!, [svgFile()]);
    await flush();

    expect(log).toEqual(['insert:a1', 'toast:图片已加入素材']);
  });

  it('单图有替换目标：替换节点并关掉对话框', async () => {
    const root = makeRoot();
    const { host, log } = makeHost({ takeImageTarget: () => 'n7' });
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-image')!, [svgFile()]);
    await flush();

    expect(log).toEqual(['replace:n7:a1', 'close']);
  });

  it('单图导入失败弹抽屉，不插入', async () => {
    const root = makeRoot();
    const { host, log } = makeHost({
      addAsset: async () => {
        throw new Error('E-IMG-TOOBIG');
      }
    });
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-image')!, [svgFile()]);
    await flush();

    expect(log).toEqual(['drawer:图片导入失败:Error: E-IMG-TOOBIG']);
  });

  it('批量素材分别统计新增与去重，并触发落盘重绘', async () => {
    const root = makeRoot();
    let n = 0;
    const { host, log } = makeHost({
      addAsset: async () => {
        n += 1;
        return { id: `a${n}`, deduped: n === 2 };
      }
    });
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-asset')!, [svgFile('1.svg'), svgFile('2.svg')]);
    await flush();

    expect(log).toEqual(['changed', 'toast:已加入素材库：新增 {count} 张，另有 {dup} 张与现有素材相同|{"count":1,"dup":1}']);
  });

  it('未选文件时什么都不做', async () => {
    const root = makeRoot();
    const { host, log } = makeHost();
    new FileIntakeView(host).bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-json')!, []);
    await flush();

    expect(log).toEqual([]);
  });

  it('重复 bind 不重复触发', async () => {
    const root = makeRoot();
    const load = vi.fn(() => ({ ok: true as const, migrated: 0 }));
    const { host } = makeHost({ loadProject: load });
    const view = new FileIntakeView(host);
    view.bind(root);
    view.bind(root);

    pick(root.querySelector<HTMLInputElement>('#wp-file-json')!, [new File(['{}'], 'p.json')]);
    await flush();

    expect(load).toHaveBeenCalledTimes(1);
    view.dispose();
  });
});
