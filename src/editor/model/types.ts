/**
 * 数据模型契约，对应设计草案 §5.1–§5.4。
 * 唯一真源是节点树 JSON；DOM 只是投影。
 */
import type { DeviceBreakpoint } from './devices';
import type { StyleRule } from './styleSheet';
import type { SiteTheme } from './theme';

export type NodeId = string;
export type AssetId = string;
export type PageId = string;

/** 5 档间距 token（§5.4 SpacingToken 映射） */
export type SpacingToken = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/**
 * 断点档位（§5.2）：默认四档对应预览宽度 375 / 768 / 1024 / 1280。
 * v2 起放开为字符串：真正的档位表在 `model/devices.ts`，插件可以注册新档
 * （例如 `2xl` 或自建 `tablet`），旧工程里的 `sm|md|lg|xl` 仍然照原样读得懂。
 */
export type Breakpoint = 'sm' | 'md' | 'lg' | 'xl' | (string & {});

/** 内置四档断点的取值顺序（面板与导出按此顺序排列，保证字节稳定） */
export const BREAKPOINTS: Breakpoint[] = ['sm', 'md', 'lg', 'xl'];

/** 意图（属性面板产出），落地分工见 §5.4 */
export interface StyleIntent {
  paddingY?: SpacingToken;
  paddingX?: SpacingToken;
  marginY?: SpacingToken;
  gap?: SpacingToken;
  textAlign?: 'left' | 'center' | 'right';
  textColor?: string;
  radius?: SpacingToken;
  background?: { type: 'none' } | { type: 'color'; value: string };
}

/** 片段引用：只存 id，不做版本比对（§9.2） */
export interface FragmentRef {
  id: string;
}

export type PropValue = string | number | boolean | { assetId: AssetId } | { html: string };

export interface TextNode {
  kind: 'text';
  id: NodeId;
  text: string;
}

export interface ElementNode {
  kind: 'element';
  id: NodeId;
  tag: string;
  attrs: Record<string, string>;
  classList: string[];
  /** 入场动效；null/缺省 = 不动 */
  anim?: AnimSpec | null;
  inlineStyle?: Record<string, string>;
  assetId?: AssetId;
  fragment: FragmentRef | null;
  /**
   * 展开自哪个片段/组件（组件插入后已展开为普通节点，该字段只作溯源：
   * 导出时据此收集片段脚本与片段样式）。
   */
  sourceFragmentId?: string;
  /**
   * 组件类型 id（`componentTypes` 注册表）：只作行为标记，结构仍以本节点树为准。
   * 由识别（导入 / 片段展开）写入，导出时按类型的 `serialize` 写回标记属性。
   */
  componentType?: string;
  props?: Record<string, PropValue>;
  slots?: Record<string, Node[]>;
  /** null = 惰性未解析（保留 rawHtml） */
  children: Node[] | null;
  rawHtml?: string;
  parseStatus?: 'ok' | 'parseError';
  intent?: StyleIntent;
  /**
   * 在哪些断点档隐藏（§5.2）。空/缺省 = 不隐藏。
   * 与 classList 里的 `sm:hidden` 是两套机制：本字段由面板写、导出成媒体查询；
   * 类名由 token 编辑器写，两者同时存在时按层序决出胜负，面板会提示冲突。
   */
  hidden?: Breakpoint[];
  /** 图层名（仅编辑器侧展示；缺省按标签名显示） */
  name?: string;
  /** 锁定：画布上不可点选（GrapesJS 的 `locked`），导出无影响 */
  locked?: boolean;
  /** 可见性：`false` = 不渲染（导出写 `hidden` 属性），画布仍留半透明占位以便解锁 */
  visible?: boolean;
  /**
   * 粘贴通道丢掉的交互（§5.11）：脚本被剥离 / 按钮被改成 span 时记下来，
   * 选中节点后检查器提示"原有交互已失效"并给出内置交互片段入口。
   * 只作编辑器侧提示，不进导出产物。
   */
  deinteracted?: { scripts: number; buttons: number };
}

export interface PageNode extends ElementNode {
  tag: 'div';
  fragment: null;
}

export type Node = ElementNode | TextNode;

export interface PageMeta {
  description?: string;
  /** 浏览器标签页标题；缺省回落到页面名称（`Page.title`） */
  title?: string;
  /** 浏览器标签页图标（素材 id） */
  faviconAssetId?: string;
  keywords?: string;
  socialTitle?: string;
  socialImageAssetId?: string;
  socialDescription?: string;
  /** 原样插入导出页 `<head>` 末尾 */
  customHead?: string;
  /** 原样插入导出页 `</body>` 之前 */
  customBody?: string;
}

export interface Page {
  id: PageId;
  title: string;
  /** 站内路径，首页固定 "/" */
  path: string;
  meta: PageMeta;
  root: PageNode;
  /**
   * 页面自定义样式集（只对本页生效，导出成 `css/pages/<page>.css`）。
   * 缺省 = 这一页没有自定义规则，老工程无需迁移。
   */
  styles?: StyleRule[];
}

export interface NavItem {
  id: string;
  label: string;
  /** 站内路径或外链 */
  href: string;
  children: NavItem[];
}

/** 站点级公共信息：站点名称仍在 `Project.name`，这里只放跨页共享的元信息 */
export interface SiteMeta {
  /** 页面没有自己的 description 时，导出到这个站点的默认描述 */
  description?: string;
  /** 导出文档的语言标签，缺省 `zh-CN` */
  lang?: string;
}

export type AssetOrigin = 'local' | 'url' | 'inline';
export type AssetMime = 'image/webp' | 'image/svg+xml' | 'application/octet-stream';

export interface AssetMeta {
  id: AssetId;
  fileName: string;
  mime: AssetMime;
  width: number;
  height: number;
  bytes: number;
  origin: AssetOrigin;
  sourceUrl?: string;
  /**
   * 外链图已抓成本地字节：画布仍用 sourceUrl 预览，导出时改用 `assets/<fileName>`。
   * 只有 origin='url' 且该字段为 true 时才有这个分叉。
   */
  localized?: boolean;
  alt: string;
  altStatus: 'confirmed' | 'pending' | 'decorative';
  /** 入库时间（ISO），素材库按它倒序；老工程没有该字段 */
  createdAt?: string;
}

export interface Project {
  /**
   * 工程结构版本。写成 `number` 而不是字面量 `1`：迁移器要能把它推到 2、3……
   * 具体当前版本见 `storage/migrations.ts` 的 `CURRENT_VERSION`。
   */
  schemaVersion: number;
  id: string;
  name: string;
  /** 站点描述与默认语言；老工程缺省时按空描述 / zh-CN 导出 */
  site?: SiteMeta;
  updatedAt: string;
  pages: Page[];
  nav: NavItem[];
  assets: Record<AssetId, AssetMeta>;
  /**
   * 站点主题（全局样式）。缺省 = 用默认主题，老工程无需迁移。
   * 取值全部落成 `--wp-*` 变量，节点类名 / 覆盖类始终能压过它。
   */
  theme?: SiteTheme;
  /**
   * 全局样式集（跨页共享的 CSS 规则），导出并进 `css/site.css`。
   * 与节点覆盖类同一层，后写者胜；`Page.styles` 优先于它。
   */
  globalStyles?: StyleRule[];
  /**
   * 净化计数（累计）：内容进入本工程时被剥离的脚本 / 标签 / 属性 / 样式 / 注释。
   * 只增不减，导出写进 report.json；老工程缺省按 0 处理。
   */
  sanitize?: SanitizeStats;
  /** 外链图片本地化失败记录（src → 失败原因），导出提醒用 */
  externalSkips?: Record<string, string>;
  /**
   * 粘贴通道的告警记录（§6.1 的 W-INLINE-DROP / W-BTN-HREF-DROP / W-ALT-CONFLICT）。
   * 只增不减，导出时并进 report.json；老工程缺省按空处理。
   */
  pasteWarnings?: PasteWarning[];
  /** 自定义设备（宽 / 高 / 媒体条件）：随工程走，重开后顶栏尺寸档仍在 */
  customDevices?: DeviceBreakpoint[];
  /** 片段库分类折叠状态：键为分类 id，值 true = 展开；缺省用分类自带的默认值 */
  libraryOpen?: Record<string, boolean>;
  /**
   * 插件状态段：键为插件的 `storageKey ?? id`，值由插件自己的 `store()` 决定。
   * 只存"跟着这份工程走"的状态（自定义面板的开关、标注数据…），全局偏好仍归 localStorage。
   */
  plugins?: Record<string, unknown>;
}

export interface SanitizeStats {
  scripts: number;
  tags: number;
  attrs: number;
  styles: number;
  comments: number;
  buttons: number;
  lazy: number;
}

/** 粘贴期告警（§6.1）：导出并进 report.json，校验抽屉同源展示 */
export interface PasteWarning {
  code: 'W-INLINE-DROP' | 'W-BTN-HREF-DROP' | 'W-ALT-CONFLICT';
  /** 人读细节（声明原文 / 被丢弃的 href / 资产名 + alt） */
  detail: string;
  /** 相关资产 id（仅 W-ALT-CONFLICT） */
  assetId?: string;
  at: string;
}

/** 入场动效（§5.2 AnimSpec） */
export interface AnimSpec {
  preset: 'fade-up' | 'fade-in' | 'scale-in' | 'slide-left' | 'slide-right';
  trigger: 'load' | 'scroll' | 'hover';
  /** 0–2000，步长 50 */
  delayMs: number;
  /** 200–1200，步长 50 */
  durationMs: number;
  easing: 'ease-out' | 'ease-in-out' | 'linear';
  /** scroll/hover 下"只播一次"；load 恒只播一次 */
  once: boolean;
}

/** 片段参数声明（§5.3） */export interface ParamSpec {
  key: string;
  label: string;
  type: 'text' | 'number' | 'image' | 'richText' | 'boolean';
  required: boolean;
  default?: string | number | boolean;
  maxLength?: number;
  min?: number;
  max?: number;
}

/** 片段插槽声明（§5.3） */
export interface SlotSpec {
  name: string;
  label: string;
  /** 空数组 = 不限；"inline" 是保留组名，指非片段节点 */
  allowedGroups: string[];
  maxItems: number;
  required?: boolean;
}

export interface FragmentManifest {
  id: string;
  name: string;
  group: string;
  scopeClass: string;
  version?: string;
  params: ParamSpec[];
  slots: SlotSpec[];
}
