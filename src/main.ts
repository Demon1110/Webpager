import { mountEditor } from './editor/app';
// 英文包不在主包里：这个 demo 自己带上，`?lang=en-US` 才看得见英文界面
import { EN_MESSAGES } from './editor/i18n/locales/en';
// 编辑器样式只作用于 `.wp-app` / `.wp-portal`，宿主页面的复位单独一份（lib 不包含它）
import './editor/styles/editor.css';
import './editor/styles/host.css';
// 滚动条单独一份：`*::-webkit-scrollbar` 这类选择器体积大又和布局无关，放一起会把 editor.css 顶过行数预算
import './editor/styles/scrollbars.css';

const host = document.getElementById('wp-app');
if (!host) throw new Error('#wp-app 不存在');

/**
 * 插件装配：
 * - `() => import(...)` 是 loader，返回的 `{ default }` 会被自动解包
 * - `notes` 提供检查器「结构」页签、片段库「快捷结构」分组、悬浮工具条 `⊞` 与菜单项
 * - `stats` 把 `notes` 声明为可选依赖，提供顶栏统计按钮
 * - `icons` 左栏「图标」面板：搜 Iconify 并插入 SVG（图标字节进素材库，导出内联）
 * - `elements` 左栏「任意元素」面板：插任意标签的空节点（原本写死在 rail 里，现已成插件）
 * - `layers` 检查器「图层」页签：图层树（点选 / 上移下移 / 拖到任意节点）
 *
 * `elements` 与 `layers` 在生产构建里也装：前者是基础插入能力，后者是图层树**唯一**的入口，
 * 少了就没有图层视图；其余两个是演示用，生产构建不带，保持纯原生编辑器。
 */
const editor = mountEditor(host, undefined, {
  // `?lang=en-US` 可在浏览器里直接看英文界面（缺的键自动回退中文）
  locale: new URLSearchParams(location.search).get('lang') ?? undefined,
  messages: { 'en-US': EN_MESSAGES },
  plugins: import.meta.env.DEV
    ? [
        () => import('./editor/plugins/notes'),
        () => import('./editor/plugins/stats'),
        () => import('./editor/plugins/icons'),
        () => import('./editor/plugins/elements'),
        () => import('./editor/plugins/layers')
      ]
    : [() => import('./editor/plugins/elements'), () => import('./editor/plugins/layers')],
  pluginsOpts: {
    stats: { label: '统计' },
    notes: { tabLabel: '结构' },
    layers: { label: '图层' }
  },
  // 一次拖拽可能连发几十次 commit，合并成一个窗口广播；coalesceMs: 0 可关掉合并
  change: { coalesceMs: 60, maxWaitMs: 400 },
  // 启动后实测 Tailwind 运行时（`p-4` 是否真的生效）；宿主可改成 'off'
  runtimeProbe: 'auto'
});

// 便于浏览器控制台调试
Object.assign(globalThis, { __wpEditor: editor });
