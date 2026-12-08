/**
 * 标签专有属性 schema：HTML 原生属性，按标签名给出可编辑字段。
 * 取值同样尽量用原生写法；未列入的属性走面板底部"任意属性"自由添加。
 *
 * 与 GrapesJS `TraitManager` 对齐的两点（v2 补）：
 * - `category`：同一标签的字段按类目分组渲染（内容 / 无障碍 / 媒体 / 交互），不再一长条平铺；
 * - `prop: 'attr' | 'field'`：同一条 trait 既能写 HTML 属性，也能写节点字段（图层名之类）。
 */

export type AttrFieldType = 'text' | 'url' | 'number' | 'boolean' | 'select';

export type AttrCategory = '内容' | '无障碍' | '媒体' | '交互' | '其他' | (string & {});

export interface AttrField {
  key: string;
  label: string;
  type: AttrFieldType;
  options?: string[];
  hint?: string;
  /** 分组类目；缺省归到 `其他` */
  category?: AttrCategory;
  /**
   * 写入目标：`attr` 写 HTML 属性（默认），`field` 写节点字段（`key` 即字段名，如 `name`）。
   */
  prop?: 'attr' | 'field';
  /** 缺省值展示用（不写进节点） */
  default?: string;
  /** 值校验；返回错误文案表示拒绝 */
  validate?: (value: string) => string | null;
}

const a = (
  key: string,
  label: string,
  type: AttrFieldType = 'text',
  extra: Partial<AttrField> = {}
): AttrField => ({ key, label, type, ...extra });

const IMAGE_FIELDS: AttrField[] = [
  a('src', 'src', 'url', { hint: 'https:// 或 assets/…', category: '内容' }),
  a('alt', 'alt 替代文本', 'text', { category: '无障碍' }),
  a('width', 'width', 'number', { category: '内容' }),
  a('height', 'height', 'number', { category: '内容' }),
  a('loading', 'loading', 'select', { options: ['eager', 'lazy'], category: '媒体' }),
  a('decoding', 'decoding', 'select', { options: ['sync', 'async', 'auto'], category: '媒体' }),
  a('fetchpriority', '加载优先级', 'select', { options: ['high', 'low', 'auto'], category: '媒体' })
];

const MEDIA_FIELDS: AttrField[] = [
  a('src', 'src', 'url'),
  a('controls', '显示控件', 'boolean'),
  a('autoplay', '自动播放', 'boolean'),
  a('loop', '循环', 'boolean'),
  a('muted', '静音', 'boolean'),
  a('playsinline', '内联播放', 'boolean'),
  a('preload', 'preload', 'select', { options: ['none', 'metadata', 'auto'] })
];

const INPUT_FIELDS: AttrField[] = [
  a('type', 'type', 'select', {
    options: ['text', 'email', 'tel', 'url', 'password', 'number', 'search', 'date', 'checkbox', 'radio', 'file', 'range']
  }),
  a('name', 'name'),
  a('value', 'value'),
  a('placeholder', '占位文本'),
  a('required', '必填', 'boolean'),
  a('disabled', '禁用', 'boolean'),
  a('readonly', '只读', 'boolean'),
  a('autocomplete', 'autocomplete', 'select', { options: ['on', 'off'] }),
  a('min', 'min'),
  a('max', 'max'),
  a('step', 'step'),
  a('accept', 'accept', 'text', { hint: 'image/*' })
];

export const TAG_ATTR_FIELDS: Record<string, AttrField[]> = {
  a: [
    a('href', 'href', 'url'),
    a('target', 'target', 'select', { options: ['_self', '_blank'] }),
    a('rel', 'rel', 'text', { hint: '_blank 时建议 noopener' }),
    a('download', 'download', 'text')
  ],
  img: IMAGE_FIELDS,
  video: [
    ...MEDIA_FIELDS,
    a('poster', '封面图', 'url'),
    a('width', 'width', 'number'),
    a('height', 'height', 'number')
  ],
  audio: MEDIA_FIELDS,
  source: [a('src', 'src', 'url'), a('type', 'MIME 类型', 'text', { hint: 'video/mp4' }), a('media', 'media')],
  iframe: [a('src', 'src', 'url'), a('title', 'title'), a('loading', 'loading', 'select', { options: ['lazy', 'eager'] })],
  input: INPUT_FIELDS,
  textarea: [
    a('name', 'name'),
    a('placeholder', '占位文本'),
    a('rows', 'rows', 'number'),
    a('cols', 'cols', 'number'),
    a('maxlength', '最大长度', 'number'),
    a('required', '必填', 'boolean'),
    a('disabled', '禁用', 'boolean')
  ],
  select: [
    a('name', 'name'),
    a('multiple', '多选', 'boolean'),
    a('size', 'size', 'number'),
    a('required', '必填', 'boolean'),
    a('disabled', '禁用', 'boolean')
  ],
  option: [a('value', 'value'), a('selected', '默认选中', 'boolean'), a('disabled', '禁用', 'boolean')],
  button: [
    a('type', 'type', 'select', { options: ['button', 'submit', 'reset'] }),
    a('name', 'name'),
    a('value', 'value'),
    a('disabled', '禁用', 'boolean')
  ],
  form: [
    a('action', 'action', 'url'),
    a('method', 'method', 'select', { options: ['get', 'post'] }),
    a('target', 'target', 'select', { options: ['_self', '_blank'] }),
    a('novalidate', '不做原生校验', 'boolean')
  ],
  label: [a('for', 'for')],
  ol: [a('start', 'start', 'number'), a('reversed', '倒序', 'boolean'), a('type', '序号类型', 'select', { options: ['1', 'a', 'A', 'i', 'I'] })],
  li: [a('value', 'value', 'number')],
  time: [a('datetime', 'datetime')],
  details: [a('open', '默认展开', 'boolean')],
  table: [],
  td: [a('colspan', 'colspan', 'number'), a('rowspan', 'rowspan', 'number')],
  th: [a('colspan', 'colspan', 'number'), a('rowspan', 'rowspan', 'number'), a('scope', 'scope', 'select', { options: ['col', 'row'] })],
  blockquote: [a('cite', 'cite', 'url')],
  meta: [a('name', 'name'), a('content', 'content')]
};

const GENERIC_FIELDS: AttrField[] = [
  a('title', 'title 提示', 'text', { category: '内容' }),
  a('id', 'id', 'text', { category: '其他' }),
  a('role', 'role', 'text', { category: '无障碍' }),
  a('aria-label', 'ARIA 名称', 'text', { category: '无障碍', hint: '读屏播报用的短名' }),
  a('aria-hidden', '对读屏隐藏', 'select', { options: ['true', 'false'], category: '无障碍' })
];

export const BOOLEAN_ATTRS = new Set([
  'controls',
  'autoplay',
  'loop',
  'muted',
  'playsinline',
  'required',
  'disabled',
  'readonly',
  'multiple',
  'selected',
  'novalidate',
  'reversed',
  'open'
]);

/** 按标签取专有字段；未知标签给通用字段 */
export function attrFieldsFor(tag: string): AttrField[] {
  const own = TAG_ATTR_FIELDS[tag.toLowerCase()] ?? [];
  const seen = new Set(own.map((field) => field.key));
  return [...own, ...GENERIC_FIELDS.filter((field) => !seen.has(field.key))];
}

/** 属性名合法性：小写字母开头，允许字母数字 `-` `:`；事件处理器一律拒绝 */
export function isValidAttrName(name: string): boolean {
  const trimmed = name.trim().toLowerCase();
  if (!/^[a-z][a-z0-9:-]*$/.test(trimmed)) return false;
  if (trimmed.startsWith('on')) return false;
  if (trimmed === 'style' || trimmed === 'class') return false;
  return true;
}

/** 可空的 URL 属性：写空字符串等于"没有链接"，是合法状态 */
export function urlAttrsOf(tag: string): Set<string> {
  const out = new Set<string>();
  for (const field of TAG_ATTR_FIELDS[tag.toLowerCase()] ?? []) {
    if (field.type === 'url') out.add(field.key);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Trait 注册：插件给某标签（或 `*` 全局）追加字段，面板下次渲染即带
 * ------------------------------------------------------------------ */

const TRAIT_CATEGORY_ORDER: AttrCategory[] = ['内容', '无障碍', '媒体', '交互', '其他'];

/**
 * 注册 trait 字段。
 * @param tag 标签名，或 `'*'` 表示所有标签都追加
 */
export function registerTraits(tag: string, fields: AttrField[], options: { override?: boolean } = {}): void {
  const key = tag.toLowerCase();
  if (key === '*') {
    for (const field of fields) {
      const index = GENERIC_FIELDS.findIndex((candidate) => candidate.key === field.key);
      if (index >= 0) {
        if (options.override) GENERIC_FIELDS[index] = field;
      } else {
        GENERIC_FIELDS.push(field);
      }
    }
    return;
  }
  const list = TAG_ATTR_FIELDS[key] ?? [];
  for (const field of fields) {
    const index = list.findIndex((candidate) => candidate.key === field.key);
    if (index >= 0) {
      if (options.override) list[index] = field;
    } else {
      list.push(field);
    }
  }
  TAG_ATTR_FIELDS[key] = list;
}

/** 注销一个 trait 字段（'*' 全局字段只从通用表移除） */
export function removeTrait(tag: string, key: string): boolean {
  const normalized = key.trim().toLowerCase();
  const target = tag.toLowerCase() === '*' ? GENERIC_FIELDS : TAG_ATTR_FIELDS[tag.toLowerCase()];
  if (!target) return false;
  const index = target.findIndex((field) => field.key === normalized);
  if (index < 0) return false;
  target.splice(index, 1);
  return true;
}

/** 按类目分组（顺序固定：内容 → 无障碍 → 媒体 → 交互 → 其他 → 自定义类目） */
export function groupTraits(fields: AttrField[]): { category: AttrCategory; fields: AttrField[] }[] {
  const buckets = new Map<AttrCategory, AttrField[]>();
  for (const field of fields) {
    const category = field.category ?? '其他';
    const list = buckets.get(category) ?? [];
    list.push(field);
    buckets.set(category, list);
  }
  const known = TRAIT_CATEGORY_ORDER.filter((category) => buckets.has(category));
  const custom = [...buckets.keys()].filter((category) => !TRAIT_CATEGORY_ORDER.includes(category));
  return [...known, ...custom].map((category) => ({ category, fields: buckets.get(category)! }));
}
