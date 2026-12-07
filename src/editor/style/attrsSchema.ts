/**
 * 标签专有属性 schema：HTML 原生属性，按标签名给出可编辑字段。
 * 取值同样尽量用原生写法；未列入的属性走面板底部"任意属性"自由添加。
 */

export type AttrFieldType = 'text' | 'url' | 'number' | 'boolean' | 'select';

export interface AttrField {
  key: string;
  label: string;
  type: AttrFieldType;
  options?: string[];
  hint?: string;
}

const a = (
  key: string,
  label: string,
  type: AttrFieldType = 'text',
  extra: Partial<AttrField> = {}
): AttrField => ({ key, label, type, ...extra });

const IMAGE_FIELDS: AttrField[] = [
  a('src', 'src', 'url', { hint: 'https:// 或 assets/…' }),
  a('alt', 'alt 替代文本'),
  a('loading', 'loading', 'select', { options: ['eager', 'lazy'] }),
  a('decoding', 'decoding', 'select', { options: ['sync', 'async', 'auto'] }),
  a('width', 'width', 'number'),
  a('height', 'height', 'number')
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

const GENERIC_FIELDS: AttrField[] = [a('title', 'title 提示'), a('id', 'id'), a('role', 'role')];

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
