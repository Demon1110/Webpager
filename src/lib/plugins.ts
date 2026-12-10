/**
 * `@demon1110/webpager/plugins` —— 插件集合子入口。
 *
 * 为什么单独一个入口：插件（尤其图标插件带的 Iconify 客户端、面板、IndexedDB 缓存）
 * 只服务「要装插件的宿主」。放进主入口，纯原生编辑器用户也得为它付下载成本；
 * 单独成 chunk 后，宿主按需挑选：
 *
 * ```ts
 * import { plugins } from '@demon1110/webpager/plugins';
 * mountEditor(host, project, { plugins: [plugins.stats] });          // 只要统计
 * mountEditor(host, project, { plugins: [plugins.icons, plugins.stats] });
 * ```
 *
 * 想自己写懒加载也行（loader 函数返回 `{ default }` 会被自动解包）：
 *
 * ```ts
 * plugins: [() => import('@demon1110/webpager/plugins').then((m) => m.plugins.icons)]
 * ```
 *
 * 这个 chunk 是**自包含**的：不 external 内核，只用到 `definePlugin` 等纯函数，
 * 所以不会出现「两份插件注册表」。插件对象本身要在编辑器创建前拿到即可。
 */
export {
    elementsPlugin,
    iconsPlugin,
    layersPlugin,
    notesPlugin,
    plugins,
    statsPlugin,
    type ElementsPluginOptions,
    type IconsPluginOptions,
    type LayersPluginOptions,
    type NotesPluginOptions,
    type PluginName,
    type StatsPluginOptions
} from '../editor/plugins';

/** 自定义图标缓存时用（`iconsPlugin` 的 `store` 选项） */
export type { IconCacheArea, IconCacheStore } from '../editor/plugins/icons';