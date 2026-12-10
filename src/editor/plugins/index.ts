/**
 * 插件总出口：所有插件在这里登记一次，对外只暴露这一份集合。
 *
 * 约定（新增插件时照做，别绕开这个文件）：
 * 1. 插件本体写在 `src/editor/plugins/<name>.ts` 或 `src/editor/plugins/<name>/index.ts`；
 * 2. 在这个文件里补上具名导出 + `plugins` 表里的一项，键就是 `pluginsOpts` 用的 id；
 * 3. `src/lib/plugins.ts`（`@demon1110/webpager/plugins`）原样转发，不需要再改一行。
 *
 * 为什么集中登记：宿主要「初始化时选插件」，最省事的写法是从一个包里取
 * `plugins.icons` / `plugins.stats`，而不是记住每个插件的内部路径。
 * 这里的模块被打成独立 chunk（见 `vite.plugins.config.ts`），不用插件的宿主不会下载它。
 */
import { elementsPlugin } from './elements';
import { iconsPlugin } from './icons';
import { layersPlugin } from './layers';
import { notesPlugin } from './notes';
import { statsPlugin } from './stats';

export { elementsPlugin, type ElementsPluginOptions } from './elements';
export { iconsPlugin, type IconsPluginOptions } from './icons';
export { layersPlugin, type LayersPluginOptions } from './layers';
export { notesPlugin, type NotesPluginOptions } from './notes';
export { statsPlugin, type StatsPluginOptions } from './stats';

/** 全部插件，键即插件 id（也就是 `pluginsOpts` 里的 key） */
export const plugins = {
  elements: elementsPlugin,
  icons: iconsPlugin,
  layers: layersPlugin,
  notes: notesPlugin,
  stats: statsPlugin
} as const;

export type PluginName = keyof typeof plugins;