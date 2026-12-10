/**
 * 图标插件的 `icon` 选项：一处给、两处生效（左栏 tab + 顶栏按钮）。
 *
 * 之前只有顶栏按钮读这个选项，左栏 tab 写死内置字形，于是「换了图标看着没变」。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorApp } from '../src/editor/app';
import { createEmptyProject } from '../src/editor/model/project';
import { iconsPlugin } from '../src/editor/plugins/icons';
import { panelManager } from '../src/editor/ui/panels';

const CUSTOM = '<svg viewBox="0 0 24 24" data-custom="1"><circle cx="12" cy="12" r="9"/></svg>';
const apps: EditorApp[] = [];

async function mount(options: Record<string, unknown>): Promise<{ app: EditorApp; host: HTMLElement }> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new EditorApp(host, createEmptyProject('图标选项'), {
    // 不真联网：面板一打开就会拉 mdi，这里给个空集合
    plugins: [iconsPlugin],
    pluginsOpts: { icons: { fetchImpl: async () => new Response('{}'), ...options } }
  });
  apps.push(app);
  await new Promise((resolve) => setTimeout(resolve, 30));
  return { app, host };
}

afterEach(() => {
  for (const app of apps.splice(0)) {
    try {
      app.destroy();
    } catch {
      // 容器可能已销毁
    }
    document.body.innerHTML = '';
  }
  for (const id of panelManager
    .getPanels()
    .filter((panel) => !panel.builtin)
    .map((panel) => panel.id)) {
    panelManager.removePanel(id);
  }
});

describe('icons 的 icon 选项', () => {
  it('左栏 tab 与顶栏按钮都用传进来的图标', async () => {
    const { host } = await mount({ icon: CUSTOM });
    const tab = host.querySelector('[data-panel-tab="icons"]');
    expect(tab?.innerHTML).toContain('data-custom="1"');
    // 顶栏那个开面板的按钮（slot 里的 icons-open）
    const slotButton = host.querySelector('[data-slot-item="icons-open"] button');
    expect(slotButton?.innerHTML).toContain('data-custom="1"');
  });

  it('不传或传空串回落到内置字形', async () => {
    for (const icon of [undefined, '   ']) {
      const { host } = await mount(icon === undefined ? {} : { icon });
      const tab = host.querySelector('[data-panel-tab="icons"]');
      expect(tab?.innerHTML).not.toContain('data-custom="1"');
      expect(tab?.innerHTML).toContain('<svg');
      document.body.innerHTML = '';
    }
  });
});
