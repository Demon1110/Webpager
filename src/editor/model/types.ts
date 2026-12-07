/**
 * 数据模型契约，对应设计草案 §5.1–§5.4。
 * 唯一真源是节点树 JSON；DOM 只是投影。
 */
import type { SiteTheme } from './theme';

export type NodeId = string;
export type AssetId = string;
export type PageId = string;

/** 5 档间距 token（§5.4 SpacingToken 映射） */
export type SpacingToken = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/** 断点档位（§5.2）：对应四档预览宽度 375 / 768 / 1024 / 1280 */
export type Breakpoint = 'sm' | 'md' | 'lg' | 'xl';

/** 四档断点的取值顺序（面板与导出按此顺序排列，保证字节稳定） */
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
}

export interface PageNode extends ElementNode {
  tag: 'div';
  fragment: null;
}

export type Node = ElementNode | TextNode;

export interface PageMeta {
  description?: string;
}

export interface Page {
  id: PageId;
  title: string;
  /** 站内路径，首页固定 "/" */
  path: string;
  meta: PageMeta;
  root: PageNode;
}

export interface NavItem {
  id: string;
  label: string;
  /** 站内路径或外链 */
  href: string;
  children: NavItem[];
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
  alt: string;
  altStatus: 'confirmed' | 'pending' | 'decorative';
}

export interface Project {
  schemaVersion: 1;
  id: string;
  name: string;
  updatedAt: string;
  pages: Page[];
  nav: NavItem[];
  assets: Record<AssetId, AssetMeta>;
  /**
   * 站点主题（全局样式）。缺省 = 用默认主题，老工程无需迁移。
   * 取值全部落成 `--wp-*` 变量，节点类名 / 覆盖类始终能压过它。
   */
  theme?: SiteTheme;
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
