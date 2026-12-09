/**
 * 编辑器外壳文案：**主包只带 `zh-CN`**。
 *
 * 只覆盖"编辑器 UI"：顶栏、页签、各面板标题、常用状态与提示。
 * 页面内容（用户搭的文字）不进 i18n——那是工程数据。
 *
 * 英文在 `./locales/en.ts`，以 `@demon1110/webpager/locales/en` 单独分发：
 * 中文宿主不必为英文付体积，英文宿主显式注入即可（`messages: { 'en-US': EN_MESSAGES }`）。
 * 插件可以 `editor.i18n.addMessages('ja-JP', { … })` 自行扩语言。
 */
import type { Messages } from '../core/i18n';

const zhCN: Messages = {
  header: {
    undo: '撤销',
    redo: '重做',
    clearPage: '清空页面内容',
    clearConfirmTitle: '清空当前页面的全部内容？',
    clearConfirmHint: '删除后可通过撤销恢复',
    clearConfirmAction: '清空',
    cancel: '取消',
    exportProject: '导出工程',
    exportSite: '导出站点',
    importProject: '导入工程',
    pasteFragment: '粘贴建片段',
    fingerprint: '几何指纹',
    saved: '已保存',
    editing: '编辑中',
    saving: '保存中…',
    memoryOnly: '仅内存',
    degraded: '已保存 · 降级副本',
    saveFailed: '存档失败 · 仅内存'
  },
  rail: {
    title: '片段库',
    search: '搜索片段',
    searchPlaceholder: '搜索片段…',
    paste: '粘贴 HTML 建片段',
    panelsAria: '左侧面板'
  },
  layout: {
    resizeRail: '拖动调整左侧面板宽度',
    resizeRailHint: '拖动调整左侧面板宽度，方向键也可微调',
    resizeInspector: '拖动调整右侧检查器宽度',
    resizeInspectorHint: '拖动调整右侧检查器宽度，方向键也可微调'
  },
  tabs: {
    page: '页面设置',
    theme: '站点主题',
    element: '元素设置',
    props: '属性',
    aria: '检查器视图'
  },
  tabHints: {
    page: '页面标题、路径与站点导航',
    theme: '全局配色、正文、标题、按钮与链接',
    element: '选中节点的样式、类名与内容',
    props: '选中节点的 HTML 标签属性：href、alt、data-*、aria-*'
  },
  section: {
    nav: '站点导航',
    pageSettings: '页面设置',
    styleSet: '样式集',
    styleSetCount: '本页 {page} / 全局 {global}',
    layers: '图层',
    classes: '类名 · Tailwind',
    css: '样式 · CSS',
    cssCount: '{count} 项',
    attrs: '标签属性',
    text: '文本内容',
    fragmentParams: '内容参数',
    fragmentEmpty: '该片段无参数',
    responsiveHidden: '响应式隐藏',
    quickStyle: '快捷样式 · 间距 / 圆角 / 配色',
    image: '图片',
    motion: '入场动效',
    more: '更多',
    customProps: '自定义属性',
    otherProps: '其他属性',
    inherited: '继承 {value}'
  },
  theme: {
    presets: '配色方案',
    scheme: '色彩模式',
    colors: '色彩',
    body: '正文',
    dark: '深色模式',
    headings: '标题',
    buttons: '按钮',
    links: '链接',
    borders: '边框'
  },
  page: {
    title: '页面标题',
    path: '站内路径',
    pages: '{count} 页',
    delete: '删除本页',
    untitled: '未命名页面'
  },
  status: {
    ready: '就绪'
  }
};

/** 内置文案包；宿主可传自己的包覆盖同名键 */
const zhUI: Messages = {
  片段参数数: '{count} 参数',
  片段插槽数: '{count} 插槽',
  节点数: '{count} 节点',
  类名数: '{count} 类名',
  类名生效数: '{count} 类名 · {active} 生效',
  片段数: '{count} 个',
  导航项数: '{count} 项',
  色彩数: '{count} 色',
  // 读屏播报：选中变化（取消选中用键本身）
  '已选中 {name}': '已选中 {name}',
  已取消选中: '已取消选中'
};

export const DEFAULT_MESSAGES: Record<string, Messages> = {
  'zh-CN': { ...zhCN, ...zhUI }
};

export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'];

/** 主包实际携带的语言包（其余靠 webpager/locales/* 或宿主的 messages 注入） */
export const BUNDLED_LOCALES = ['zh-CN'];
