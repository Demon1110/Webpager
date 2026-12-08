/**
 * 英文界面包（按主题分文件）。键是中文原文，缺条目时回退中文。
 */
/** 节点路径、受限模式、设备管理器、片段库分类 */
export const MISC_EN: Record<string, string> = {
  '路径': 'Path',
  '页面根': 'Page root',
  '深度': 'Depth',
  '子树节点': 'Subtree nodes',
  '插槽内节点': 'Nodes in slots',
  '兄弟位置': 'Sibling index',
  '本页签由插件 {name} 提供，插件未启用时这里会消失。': 'This tab comes from plugin {name}; it disappears when the plugin is off.',
  '插入失败：{reason}': 'Insert failed: {reason}',
  '本页 {nodes} 个节点 · {blocks} 个顶层块': '{nodes} nodes on this page · {blocks} top-level blocks',
  '选中一个节点，这里会显示它从页面根开始的路径。': 'Select a node to see its path from the page root.',
  '受限模式': 'Restricted mode',
  'Tailwind 运行时未生效：间距 / 对齐 / 圆角等意图改为写覆盖类，粘贴建片段与含 Tailwind 类工程的导入已禁用；导出不产出 utilities.css，报告记 runtimeMode=restricted。':
    'Tailwind runtime is unavailable: spacing / alignment / radius intents now write override classes; pasted fragments and importing projects with Tailwind classes are disabled; the export omits utilities.css and the report records runtimeMode=restricted.',
  '受限模式下不可用：Tailwind 运行时未生效': 'Unavailable in restricted mode: Tailwind runtime is not active',
  '受限模式导出': 'Export in restricted mode',
  'Tailwind 运行时未生效，本次导出不会产出 css/utilities.css：所有意图已落成覆盖类，报告会记 runtimeMode=restricted。确认继续？':
    'Tailwind runtime is unavailable, so this export will not include css/utilities.css and every intent is written as an override class (report: runtimeMode=restricted). Continue?',
  '仍然导出': 'Export anyway',
  '导入被拒绝': 'Import rejected',
  '受限模式不接受含 Tailwind 类的工程：这些类在导出时不产出 utilities.css，页面会掉样式。请换一个不含 Tailwind 类的工程，或在运行时恢复后重试。':
    'Restricted mode does not accept projects with Tailwind classes: those classes lose their utilities.css on export and the page falls back to unstyled. Import a project without Tailwind classes, or retry once the runtime is available.',
  '受限模式：新增类名不会生成 utility，已在输入框禁用；样式请用「CSS 属性」面板落覆盖类。':
    'Restricted mode: new class names generate no utilities, so the input is disabled. Use the CSS properties panel to write override classes instead.',
  '原有交互已失效': 'The original interactions no longer work',
  '粘贴时剥离了 {count} 个脚本': 'Paste stripped {count} script(s)',
  '{count} 个按钮的交互被去掉': '{count} button interaction(s) were removed',
  '；需要交互请用内置片段重新拼，静态导出只保留样式与链接。':
    '; rebuild the interaction with a built-in fragment — static exports keep only styles and links.',
  '插入轮播': 'Insert carousel',
  '插入移动端抽屉': 'Insert mobile drawer',
  '知道了': 'Got it',
  '设备管理器': 'Devices',
  '宽度（px，0 = 自适应）': 'Width (px, 0 = fluid)',
  '高度（px，0 = 跟随内容）': 'Height (px, 0 = fit content)',
  '删除设备': 'Remove device',
  'id，如 2xl': 'id, e.g. 2xl',
  '标签': 'Label',
  '宽': 'W',
  '高（可空）': 'H (optional)',
  '媒体条件，如 (min-width: 1536px)': 'Media query, e.g. (min-width: 1536px)',
  '自定义设备的宽高决定顶栏预览档；媒体条件为空时只当纯预览尺寸，不进隐藏档与导出媒体查询。':
    'Custom width/height drive the top-bar preview size; an empty media query means preview-only and stays out of hidden breakpoints and exported media queries.',
  '内置设备不能删除': 'Built-in devices cannot be removed',
  '设备 id 只能用小写字母 / 数字 / 连字符，且以字母开头':
    'Device id must be lowercase letters / digits / hyphens, starting with a letter',
  '设备 id 已存在': 'Device id already exists',
  '仅预览': 'Preview only',
  '画布宽度': 'Canvas width',
  '内容片段': 'Content snippets',
  '导航片段': 'Nav snippets',
  '展开或收起分类': 'Expand or collapse category',
};
