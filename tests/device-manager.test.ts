/**
 * 设备管理器：自定义宽高 / 增删改 / 断点过滤 / 变更订阅。
 */
import { describe, expect, it } from 'vitest';
import { DeviceManager, deviceManager } from '../src/editor/model/devices';

function seed(): DeviceManager {
  return new DeviceManager([
    { id: 'sm', label: '小屏', media: '(max-width: 639px)', range: '≤639', width: 375, builtin: true },
    { id: 'xl', label: '大屏', media: '(min-width: 1280px)', range: '≥1280', width: 1280, builtin: true }
  ]);
}

describe('DeviceManager', () => {
  it('自定义设备带宽高，出现在列表与按宽反查里', () => {
    const manager = seed();
    const dispose = manager.add({ id: 'fold', label: '折叠屏', width: 717, height: 512, media: '', range: '仅预览' });
    const added = manager.get('fold');
    expect(added).toMatchObject({ width: 717, height: 512, builtin: false });
    expect(manager.byWidth(717)?.id).toBe('fold');
    expect(manager.byWidth(0)).toBeNull();
    dispose();
    expect(manager.get('fold')).toBeNull();
  });

  it('改宽高 / 改标签只对自定义档生效，内置档不可改', () => {
    const manager = seed();
    manager.add({ id: 'watch', label: '手表', width: 320, height: 320, media: '', range: '' });
    expect(manager.update('watch', { width: 360, height: 400 })).toBe(true);
    expect(manager.get('watch')).toMatchObject({ width: 360, height: 400 });
    expect(manager.update('sm', { width: 400 })).toBe(false);
    expect(manager.get('sm')?.width).toBe(375);
  });

  it('内置档不能覆盖、不能删除；自定义档可以删', () => {
    const manager = seed();
    manager.add({ id: 'sm', label: '假小屏', width: 1, media: '', range: '' });
    expect(manager.get('sm')?.label).toBe('小屏');
    expect(manager.remove('sm')).toBe(false);
    manager.add({ id: '2xl', label: '超宽', width: 1536, media: '(min-width: 1536px)', range: '≥1536' });
    expect(manager.remove('2xl')).toBe(true);
  });

  it('只有带媒体条件的设备算断点（导出媒体查询只认它们）', () => {
    const manager = seed();
    manager.add({ id: 'preview', label: '纯预览', width: 900, media: '', range: '' });
    expect(manager.breakpoints().map((device) => device.id)).toEqual(['sm', 'xl']);
  });

  it('变更订阅在增 / 改 / 删时触发，注销后不再触发', () => {
    const manager = seed();
    const seen: string[][] = [];
    const off = manager.onChange((list) => seen.push(list.map((device) => device.id)));
    manager.add({ id: 'a', label: 'A', width: 100, media: '', range: '' });
    manager.update('a', { width: 120 });
    manager.remove('a');
    expect(seen).toHaveLength(3);
    off();
    manager.add({ id: 'b', label: 'B', width: 200, media: '', range: '' });
    expect(seen).toHaveLength(3);
  });

  it('全局单例的内置四档 id 稳定（旧工程与 Tailwind 变体前缀不受影响）', () => {
    expect(deviceManager.getAll().map((device) => device.id)).toEqual(['sm', 'md', 'lg', 'xl']);
    expect(deviceManager.getAll().every((device) => device.builtin === true)).toBe(true);
  });
});
