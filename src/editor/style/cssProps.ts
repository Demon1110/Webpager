/**
 * 通用 CSS 属性 schema（面板唯一来源）。
 *
 * 设计口径：
 * - 属性名与取值一律用 CSS 原生写法，不做自造枚举；`select` 只用于取值集合封闭的属性（display / position 等）。
 * - `inherited: true` 表示这是 CSS 可继承属性：本级不设值时展示父级计算值 + "继承"标记，重置即回到继承。
 * - 列表只收常用项，新增属性往 `CSS_FIELDS` 里追加一行即可，面板与校验自动跟随。
 */

export type CssGroupId = 'layout' | 'size' | 'spacing' | 'typography' | 'background' | 'border' | 'effect' | 'position' | (string & {});

/**
 * 控件类型。内置四种，但**不封闭**：插件注册了新控件类型（`spacing` / `shadow` / `segmented`…）后，
 * 字段里直接写这个字符串即可，面板会交给对应控件的 `render/bind` 去渲染。
 */
export type CssFieldType = 'text' | 'number' | 'color' | 'select' | (string & {});

/** 字段之间的动态依赖：display=flex 才出 flex 方向，position 非 static 才出 inset */
export interface CssFieldCondition {
  /** 依赖的属性名 */
  prop?: string;
  /** 取值命中任意一项即可 */
  equals?: string[];
  /** 取值不等于任意一项即可 */
  notEquals?: string[];
  /** 是否有值 */
  presence?: 'empty' | 'value';
  /** 本级为空时是否退回画布计算值（类名/全局样式生效的场景），默认 true */
  computed?: boolean;
  /** 依赖属性是否取父元素（flex/grid 子项属性用） */
  parent?: boolean;
  allOf?: CssFieldCondition[];
  anyOf?: CssFieldCondition[];
}

export interface CssConditionContext {
  /** 本级声明值 */
  valueOf(prop: string): string;
  /** 画布计算值，用于类名或继承生效的场景 */
  computedOf(prop: string): string;
  /** 父元素画布计算值；不提供时按空值处理 */
  parentComputedOf?(prop: string): string;
  /** 当前节点标签，配合 `tags` 过滤 */
  tag?: string;
}

export interface CssField {
  /** CSS 属性名，同时是 `inlineStyle` 的键 */
  prop: string;
  label: string;
  group: CssGroupId;
  type: CssFieldType;
  /** select 的封闭取值 */
  options?: string[];
  /** 输入提示（placeholder），只作引导不参与校验 */
  hint?: string;
  inherited?: boolean;
  /** 从另一条字段继承（GrapesJS `PropertyFactory.add(prop, def, {from})` 的同义写法） */
  from?: string;
  /** 面板隐藏但保留在 schema 里（例如靠复合控件管理的那几条） */
  hidden?: boolean;
  /** 只在这些标签上出现 */
  tags?: string[];
  /** 动态依赖：不满足时整行隐藏，但已写入的值保留 */
  when?: CssFieldCondition;
  /** 附加参数，交给控件自己解释（单位集合、预设列表、步长…） */
  meta?: Record<string, unknown>;
}

export interface CssGroupMeta {
  id: CssGroupId;
  label: string;
}

export const CSS_GROUPS: CssGroupMeta[] = [
  { id: 'layout', label: '布局' },
  { id: 'size', label: '尺寸' },
  { id: 'spacing', label: '间距' },
  { id: 'typography', label: '排版' },
  { id: 'background', label: '背景' },
  { id: 'border', label: '边框' },
  { id: 'effect', label: '效果' },
  { id: 'position', label: '定位' }
];

const f = (
  prop: string,
  label: string,
  group: CssGroupId,
  type: CssFieldType = 'text',
  extra: Partial<CssField> = {}
): CssField => ({ prop, label, group, type, ...extra });

const FLEX_DISPLAY: CssFieldCondition = { prop: 'display', equals: ['flex', 'inline-flex'] };
const GRID_DISPLAY: CssFieldCondition = { prop: 'display', equals: ['grid', 'inline-grid'] };
const BOX_LAYOUT: CssFieldCondition = { prop: 'display', equals: ['flex', 'inline-flex', 'grid', 'inline-grid'] };
const POSITIONED: CssFieldCondition = { prop: 'position', equals: ['relative', 'absolute', 'fixed', 'sticky'] };
const FLEX_PARENT: CssFieldCondition = { parent: true, prop: 'display', equals: ['flex', 'inline-flex'] };
const BOX_PARENT: CssFieldCondition = { parent: true, prop: 'display', equals: ['flex', 'inline-flex', 'grid', 'inline-grid'] };
const GRID_PARENT: CssFieldCondition = { parent: true, prop: 'display', equals: ['grid', 'inline-grid'] };

export const CSS_FIELDS: CssField[] = [
  // ---------- 布局 ----------
  f('display', 'display', 'layout', 'select', {
    options: ['block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid', 'contents', 'none']
  }),
  f('flex-direction', 'flex 方向', 'layout', 'select', {
    options: ['row', 'row-reverse', 'column', 'column-reverse'],
    when: FLEX_DISPLAY
  }),
  f('flex-wrap', 'flex 换行', 'layout', 'select', { options: ['nowrap', 'wrap', 'wrap-reverse'], when: FLEX_DISPLAY }),
  f('justify-content', '主轴对齐', 'layout', 'select', {
    options: ['flex-start', 'center', 'flex-end', 'space-between', 'space-around', 'space-evenly'],
    when: BOX_LAYOUT
  }),
  f('align-items', '交叉轴对齐', 'layout', 'select', {
    options: ['stretch', 'flex-start', 'center', 'flex-end', 'baseline'],
    when: BOX_LAYOUT
  }),
  f('align-content', '多行对齐', 'layout', 'select', {
    options: ['stretch', 'flex-start', 'center', 'flex-end', 'space-between', 'space-around'],
    when: {
      anyOf: [{ allOf: [FLEX_DISPLAY, { prop: 'flex-wrap', notEquals: ['nowrap'] }] }, GRID_DISPLAY]
    }
  }),
  f('justify-items', '网格单元对齐', 'layout', 'select', { options: ['start', 'center', 'end', 'stretch'], when: GRID_DISPLAY }),
  f('place-items', 'place-items', 'layout', 'text', { hint: 'center / start end', when: GRID_DISPLAY }),
  f('align-self', '自身对齐', 'layout', 'select', {
    options: ['auto', 'stretch', 'flex-start', 'center', 'flex-end', 'baseline'],
    when: BOX_PARENT
  }),
  f('flex-grow', 'flex-grow', 'layout', 'number', { when: FLEX_PARENT }),
  f('flex-shrink', 'flex-shrink', 'layout', 'number', { when: FLEX_PARENT }),
  f('flex-basis', 'flex-basis', 'layout', 'text', { hint: 'auto / 0 / 200px', when: FLEX_PARENT }),
  f('order', 'order', 'layout', 'number', { when: BOX_PARENT }),
  f('gap', 'gap', 'layout', 'text', { hint: '16px / 1rem', when: BOX_LAYOUT }),
  f('row-gap', '行间距', 'layout', 'text', { when: BOX_LAYOUT }),
  f('column-gap', '列间距', 'layout', 'text', { when: BOX_LAYOUT }),
  f('grid-template-columns', 'grid 列', 'layout', 'text', { hint: 'repeat(3, 1fr)', when: GRID_DISPLAY }),
  f('grid-template-rows', 'grid 行', 'layout', 'text', { when: GRID_DISPLAY }),
  f('grid-auto-flow', 'grid 流向', 'layout', 'select', {
    options: ['row', 'column', 'dense', 'row dense', 'column dense'],
    when: GRID_DISPLAY
  }),
  f('grid-column', 'grid-column', 'layout', 'text', { hint: '1 / 3', when: GRID_PARENT }),
  f('grid-row', 'grid-row', 'layout', 'text', { hint: 'auto / span 2', when: GRID_PARENT }),

  // ---------- 尺寸 ----------
  f('width', 'width', 'size', 'text', { hint: 'auto / 100% / 320px' }),
  f('height', 'height', 'size', 'text', { hint: 'auto / 240px' }),
  f('min-width', 'min-width', 'size', 'text'),
  f('min-height', 'min-height', 'size', 'text'),
  f('max-width', 'max-width', 'size', 'text', { hint: '72rem' }),
  f('max-height', 'max-height', 'size', 'text'),
  f('aspect-ratio', '宽高比', 'size', 'text', { hint: '16 / 9' }),
  f('overflow', 'overflow', 'size', 'select', { options: ['visible', 'hidden', 'clip', 'scroll', 'auto'] }),
  f('overflow-x', 'overflow-x', 'size', 'select', { options: ['visible', 'hidden', 'scroll', 'auto'] }),
  f('overflow-y', 'overflow-y', 'size', 'select', { options: ['visible', 'hidden', 'scroll', 'auto'] }),
  f('object-fit', 'object-fit', 'size', 'select', {
    options: ['fill', 'contain', 'cover', 'none', 'scale-down'],
    tags: ['img', 'video', 'iframe', 'object']
  }),
  f('object-position', 'object-position', 'size', 'text', {
    hint: 'center / top',
    tags: ['img', 'video', 'iframe', 'object'],
    when: { prop: 'object-fit', equals: ['contain', 'cover', 'none', 'scale-down'] }
  }),

  // ---------- 间距 ----------
  f('padding', 'padding', 'spacing', 'text', { hint: '16px 24px' }),
  f('padding-top', 'padding-top', 'spacing', 'text'),
  f('padding-right', 'padding-right', 'spacing', 'text'),
  f('padding-bottom', 'padding-bottom', 'spacing', 'text'),
  f('padding-left', 'padding-left', 'spacing', 'text'),
  f('margin', 'margin', 'spacing', 'text', { hint: '0 auto' }),
  f('margin-top', 'margin-top', 'spacing', 'text'),
  f('margin-right', 'margin-right', 'spacing', 'text'),
  f('margin-bottom', 'margin-bottom', 'spacing', 'text'),
  f('margin-left', 'margin-left', 'spacing', 'text'),

  // ---------- 排版（多数可继承）----------
  f('font-family', '字体', 'typography', 'text', { inherited: true }),
  f('font-size', '字号', 'typography', 'text', { hint: '16px / 1.5rem', inherited: true }),
  f('font-weight', '字重', 'typography', 'select', {
    options: ['300', '400', '500', '600', '700', '800'],
    inherited: true
  }),
  f('font-style', '字形', 'typography', 'select', { options: ['normal', 'italic', 'oblique'], inherited: true }),
  f('line-height', '行高', 'typography', 'text', { hint: '1.5 / 24px', inherited: true }),
  f('letter-spacing', '字距', 'typography', 'text', { hint: '0.02em', inherited: true }),
  f('word-spacing', '词距', 'typography', 'text', { inherited: true }),
  f('text-align', '对齐', 'typography', 'select', {
    options: ['left', 'center', 'right', 'justify'],
    inherited: true
  }),
  f('text-indent', '首行缩进', 'typography', 'text', { inherited: true }),
  f('text-transform', '大小写', 'typography', 'select', {
    options: ['none', 'uppercase', 'lowercase', 'capitalize'],
    inherited: true
  }),
  f('text-decoration', '修饰线', 'typography', 'text', { hint: 'underline / none' }),
  f('color', '文字颜色', 'typography', 'color', { inherited: true }),
  f('white-space', '空白处理', 'typography', 'select', { options: ['normal', 'nowrap', 'pre', 'pre-wrap', 'pre-line'] }),
  f('word-break', '断行', 'typography', 'select', { options: ['normal', 'break-all', 'keep-all', 'break-word'] }),
  f('list-style-type', '列表符号', 'typography', 'text', { hint: 'disc / none', inherited: true, tags: ['ul', 'ol', 'li'] }),

  // ---------- 背景 ----------
  f('background-color', '背景色', 'background', 'color'),
  f('background-image', '背景图', 'background', 'text', { hint: 'url(assets/x.webp) / linear-gradient(...)' }),
  f('background-size', '背景尺寸', 'background', 'text', {
    hint: 'cover / contain',
    when: { prop: 'background-image', presence: 'value', notEquals: ['none'] }
  }),
  f('background-position', '背景位置', 'background', 'text', {
    hint: 'center',
    when: { prop: 'background-image', presence: 'value', notEquals: ['none'] }
  }),
  f('background-repeat', '背景重复', 'background', 'select', {
    options: ['no-repeat', 'repeat', 'repeat-x', 'repeat-y'],
    when: { prop: 'background-image', presence: 'value', notEquals: ['none'] }
  }),

  // ---------- 边框 ----------
  f('border-width', '边框宽度', 'border', 'text', { hint: '1px' }),
  f('border-style', '边框线型', 'border', 'select', {
    options: ['none', 'solid', 'dashed', 'dotted', 'double']
  }),
  f('border-color', '边框颜色', 'border', 'color'),
  f('border-radius', '圆角', 'border', 'text', { hint: '12px / 9999px' }),

  // ---------- 效果 ----------
  f('box-shadow', '阴影', 'effect', 'text', { hint: '0 8px 24px rgba(0,0,0,.08)' }),
  f('opacity', '不透明度', 'effect', 'number', { hint: '0 – 1' }),
  f('transform', '变换', 'effect', 'text', { hint: 'translateY(-4px)' }),
  f('transition', '过渡', 'effect', 'text', { hint: 'all .2s ease' }),
  f('filter', '滤镜', 'effect', 'text', { hint: 'blur(2px) / grayscale(1)' }),
  f('cursor', '鼠标指针', 'effect', 'select', { options: ['auto', 'default', 'pointer', 'text', 'move', 'not-allowed'] }),

  // ---------- 定位 ----------
  f('position', 'position', 'position', 'select', {
    options: ['static', 'relative', 'absolute', 'fixed', 'sticky']
  }),
  f('top', 'top', 'position', 'text', { when: POSITIONED }),
  f('right', 'right', 'position', 'text', { when: POSITIONED }),
  f('bottom', 'bottom', 'position', 'text', { when: POSITIONED }),
  f('left', 'left', 'position', 'text', { when: POSITIONED }),
  f('inset', 'inset', 'position', 'text', { hint: '0', when: POSITIONED }),
  f('z-index', 'z-index', 'position', 'number'),
  f('float', 'float', 'position', 'select', {
    options: ['none', 'left', 'right'],
    when: { parent: true, prop: 'display', notEquals: ['flex', 'inline-flex', 'grid', 'inline-grid'] }
  }),
  f('clear', 'clear', 'position', 'select', {
    options: ['none', 'left', 'right', 'both'],
    when: { parent: true, prop: 'display', notEquals: ['flex', 'inline-flex', 'grid', 'inline-grid'] }
  })
];

const BY_PROP = new Map<string, CssField>();

/** 解析 `from` 继承：基字段在前、自身字段覆盖在后；链深上限 8，防环 */
function resolveField(field: CssField, depth = 0): CssField {
  if (!field.from || depth > 8) return field;
  const base = CSS_FIELDS.find((candidate) => candidate.prop === field.from);
  if (!base) return field;
  const resolvedBase = resolveField(base, depth + 1);
  return { ...resolvedBase, ...field, from: field.from };
}

function rebuildIndex(): void {
  BY_PROP.clear();
  for (const field of CSS_FIELDS) BY_PROP.set(field.prop, resolveField(field));
}

rebuildIndex();

/**
 * 插件注册字段（同 prop 时默认追加到末尾不覆盖；`override: true` 才替换）。
 * 注册后立即生效：面板下一次渲染就会带上它。
 */
export function registerCssFields(fields: CssField[], options: { override?: boolean } = {}): void {
  for (const field of fields) {
    const index = CSS_FIELDS.findIndex((candidate) => candidate.prop === field.prop);
    if (index >= 0) {
      if (!options.override) continue;
      CSS_FIELDS[index] = field;
    } else {
      CSS_FIELDS.push(field);
    }
  }
  rebuildIndex();
}

/** 插件注册属性分组（`CSS_GROUPS` 是数据，顺序即面板顺序） */
export function registerCssGroup(meta: CssGroupMeta, options: { override?: boolean } = {}): void {
  const index = CSS_GROUPS.findIndex((candidate) => candidate.id === meta.id);
  if (index >= 0) {
    if (options.override) CSS_GROUPS[index] = meta;
    return;
  }
  CSS_GROUPS.push(meta);
}

export function cssField(prop: string): CssField | undefined {
  return BY_PROP.get(prop);
}

export function fieldsOfGroup(group: CssGroupId): CssField[] {
  return CSS_FIELDS.filter((field) => field.group === group).map((field) => BY_PROP.get(field.prop) ?? field);
}

function conditionMatches(condition: CssFieldCondition, context: CssConditionContext): boolean {
  if (condition.allOf && !condition.allOf.every((child) => conditionMatches(child, context))) return false;
  if (condition.anyOf && !condition.anyOf.some((child) => conditionMatches(child, context))) return false;
  if (!condition.prop) return true;
  const declared = condition.parent ? '' : context.valueOf(condition.prop).trim();
  const computed = condition.parent
    ? (context.parentComputedOf?.(condition.prop) ?? '')
    : context.computedOf(condition.prop);
  const raw = declared || (condition.computed === false ? '' : computed.trim());
  const value = raw.toLowerCase();
  if (condition.presence === 'empty' && value !== '') return false;
  if (condition.presence === 'value' && value === '') return false;
  if (condition.equals && !condition.equals.some((item) => item.toLowerCase() === value)) return false;
  if (condition.notEquals && condition.notEquals.some((item) => item.toLowerCase() === value)) return false;
  return true;
}

/** 字段是否应在当前元素上出现：标签过滤 + 依赖条件；插件字段同样适用 */
export function isCssFieldVisible(field: CssField, context: CssConditionContext): boolean {
  if (field.tags && (!context.tag || !field.tags.includes(context.tag))) return false;
  return !field.when || conditionMatches(field.when, context);
}

/** 面板要渲染的全部字段（已解析继承、去掉 hidden） */
export function visibleFields(): CssField[] {
  return CSS_FIELDS.filter((field) => !field.hidden).map((field) => BY_PROP.get(field.prop) ?? field);
}

/** 允许的 CSS 属性名：只放行 schema 内属性 + `--*` 自定义属性，避免把任意字符串写进覆盖类 */
export function isKnownCssProp(prop: string): boolean {
  return BY_PROP.has(prop) || /^--[a-zA-Z0-9_-]+$/.test(prop);
}

const UNSAFE_VALUE = /javascript:|expression\s*\(|-moz-binding|<|>/i;

/**
 * 取值校验：语法交给浏览器 `CSS.supports`，另加注入字符黑名单。
 * 无 `CSS` 全局（部分测试环境）时退化为黑名单校验。
 */
export function isValidCssValue(prop: string, value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return false;
  if (UNSAFE_VALUE.test(trimmed)) return false;
  if (prop.startsWith('--')) return true;
  const css = (globalThis as { CSS?: typeof CSS }).CSS;
  if (css && typeof css.supports === 'function') {
    try {
      return css.supports(prop, trimmed);
    } catch {
      return false;
    }
  }
  return true;
}
