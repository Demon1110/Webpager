/**
 * 基础组件：最小可用的单元素积木（布局 / 文字 / 按钮 / 链接 / 图片 / 视频 / 表单）。
 * 与内置片段同构（都是 manifest + 模板），复用拖拽、参数、导出白名单整条链路；
 * 差别只在片段库里的归类与卡片密度。
 */
import type { ParamSpec, SlotSpec } from '../model/types';
import type { BuiltinFragment } from './registry';

export type BasicCategory = '布局' | '文字' | '按钮' | '链接' | '图片' | '视频' | '表单';

export interface BasicComponent extends BuiltinFragment {
  category: BasicCategory;
}

const scope = (id: string): string => `wp-f-${id}`;

const text = (key: string, label: string, value = '', maxLength = 120): ParamSpec => ({
  key,
  label,
  type: 'text',
  required: false,
  default: value,
  maxLength
});

const slot = (name: string, label: string, maxItems = 20): SlotSpec => ({
  name,
  label,
  allowedGroups: [],
  maxItems
});

/** 占位图：内联 SVG，不产生外链告警，也不占 assets */
const PLACEHOLDER =
  "data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='960' height='640'%3E%3Crect width='960' height='640' fill='%23e2e8f0'/%3E%3C/svg%3E";

export const BASIC_COMPONENTS: BasicComponent[] = [
  // ---------- 布局 ----------
  {
    id: 'basic-container',
    name: '容器',
    group: 'layout',
    category: '布局',
    scopeClass: scope('basic-container'),
    version: '1.0.0',
    params: [],
    slots: [slot('items', '内容', 30)],
    styleCss: '',
    templateHtml: `<section class="px-6 py-12 md:px-10"><div class="mx-auto max-w-screen-lg"><slot name="items"></slot></div></section>`
  },
  {
    id: 'basic-columns',
    name: '两栏',
    group: 'layout',
    category: '布局',
    scopeClass: scope('basic-columns'),
    version: '1.0.0',
    params: [],
    slots: [slot('left', '左栏'), slot('right', '右栏')],
    styleCss: '',
    templateHtml: `<section class="px-6 py-10"><div class="mx-auto grid max-w-screen-lg gap-8 md:grid-cols-2"><div><slot name="left"></slot></div><div><slot name="right"></slot></div></div></section>`
  },
  {
    id: 'basic-divider',
    name: '分隔线',
    group: 'layout',
    category: '布局',
    scopeClass: scope('basic-divider'),
    version: '1.0.0',
    params: [],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-6"><hr class="mx-auto max-w-screen-lg border-t border-slate-200"></div>`
  },

  // ---------- 文字 ----------
  {
    id: 'basic-heading',
    name: '标题',
    group: 'text',
    category: '文字',
    scopeClass: scope('basic-heading'),
    version: '1.0.0',
    params: [text('text', '标题文字', '标题文字')],
    slots: [],
    styleCss: '',
    templateHtml: `<section class="px-6 py-8"><h2 class="mx-auto max-w-screen-lg text-3xl font-bold text-slate-900">{{param.text}}</h2></section>`
  },
  {
    id: 'basic-paragraph',
    name: '段落',
    group: 'text',
    category: '文字',
    scopeClass: scope('basic-paragraph'),
    version: '1.0.0',
    params: [text('text', '正文', '在这里写一段说明文字。', 600)],
    slots: [],
    styleCss: '',
    templateHtml: `<section class="px-6 py-4"><p class="mx-auto max-w-screen-lg text-base leading-7 text-slate-600">{{param.text}}</p></section>`
  },
  {
    id: 'basic-caption',
    name: '小字说明',
    group: 'text',
    category: '文字',
    scopeClass: scope('basic-caption'),
    version: '1.0.0',
    params: [text('text', '说明文字', '补充说明一行。', 200)],
    slots: [],
    styleCss: '',
    templateHtml: `<section class="px-6 py-3"><p class="mx-auto max-w-screen-lg text-sm text-slate-500">{{param.text}}</p></section>`
  },

  // ---------- 按钮 ----------
  {
    id: 'basic-button-primary',
    name: '主按钮',
    group: 'form',
    category: '按钮',
    scopeClass: scope('basic-button-primary'),
    version: '1.0.0',
    params: [text('label', '按钮文字', '立即开始'), text('href', '链接地址', '#')],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-4"><a href="{{param.href}}" class="wp-t-btn pointer-events-none px-5 py-2.5 text-sm">{{param.label}}</a></div>`
  },
  {
    id: 'basic-button-secondary',
    name: '次按钮',
    group: 'form',
    category: '按钮',
    scopeClass: scope('basic-button-secondary'),
    version: '1.0.0',
    params: [text('label', '按钮文字', '了解更多'), text('href', '链接地址', '#')],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-4"><a href="{{param.href}}" class="wp-t-btn wp-t-btn--ghost pointer-events-none px-5 py-2.5 text-sm">{{param.label}}</a></div>`
  },
  {
    id: 'theme-toggle',
    name: '明暗切换',
    group: 'form',
    category: '按钮',
    scopeClass: scope('theme-toggle'),
    version: '1.0.0',
    params: [text('label', '按钮文字', '明暗')],
    slots: [],
    styleCss: '',
    // 太阳 / 月亮靠 `.dark` 类互相顶掉（见 base.css 的 .wp-theme-toggle 规则），
    // 点击由 js/theme.js 处理：改根元素 `.dark`、记住选择，样式一行都不用改
    templateHtml: `<button type="button" class="wp-theme-toggle"><span class="wp-theme-toggle-sun" aria-hidden="true">☀</span><span class="wp-theme-toggle-moon" aria-hidden="true">☾</span><span class="text-sm">{{param.label}}</span></button>`
  },

  // ---------- 链接 ----------
  {
    id: 'basic-link',
    name: '文字链接',
    group: 'text',
    category: '链接',
    scopeClass: scope('basic-link'),
    version: '1.0.0',
    params: [text('label', '链接文字', '查看详情'), text('href', '链接地址', '#')],
    slots: [],
    styleCss: '',
    templateHtml: `<p class="px-6 py-3 text-base"><a href="{{param.href}}" class="wp-t-link pointer-events-none">{{param.label}}</a></p>`
  },

  // ---------- 图片 ----------
  {
    id: 'basic-image',
    name: '图片',
    group: 'media',
    category: '图片',
    scopeClass: scope('basic-image'),
    version: '1.0.0',
    params: [
      text('src', '图片地址', PLACEHOLDER, 2000),
      text('alt', '替代文本', '示例图片'),
      text('caption', '图注', '')
    ],
    slots: [],
    styleCss: '',
    templateHtml: `<figure class="px-6 py-6"><img src="{{param.src}}" alt="{{param.alt}}" width="960" height="640" class="mx-auto w-full max-w-screen-md rounded-xl bg-slate-200 object-cover"><figcaption class="mx-auto mt-2 max-w-screen-md text-center text-sm text-slate-500">{{param.caption}}</figcaption></figure>`
  },

  // ---------- 视频 ----------
  {
    id: 'basic-video',
    name: '视频',
    group: 'media',
    category: '视频',
    scopeClass: scope('basic-video'),
    version: '1.0.0',
    params: [text('src', '视频地址', '', 2000)],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-6"><video src="{{param.src}}" controls class="pointer-events-none mx-auto w-full max-w-screen-md rounded-xl bg-slate-900"></video></div>`
  },

  // ---------- 表单 ----------
  {
    id: 'basic-input',
    name: '输入框',
    group: 'form',
    category: '表单',
    scopeClass: scope('basic-input'),
    version: '1.0.0',
    params: [
      text('label', '字段名', '邮箱'),
      text('placeholder', '占位提示', 'you@example.com'),
      text('type', '输入类型', 'email'),
      text('name', '字段名 name', 'email')
    ],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-4"><label class="mx-auto block max-w-screen-sm"><span class="mb-1 block text-sm font-medium text-slate-700">{{param.label}}</span><input type="{{param.type}}" name="{{param.name}}" placeholder="{{param.placeholder}}" class="wp-t-field pointer-events-none w-full px-3 py-2"></label></div>`
  },
  {
    id: 'basic-textarea',
    name: '多行文本',
    group: 'form',
    category: '表单',
    scopeClass: scope('basic-textarea'),
    version: '1.0.0',
    params: [text('label', '字段名', '留言'), text('placeholder', '占位提示', '想说的话…'), text('name', '字段名 name', 'message')],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-4"><label class="mx-auto block max-w-screen-sm"><span class="mb-1 block text-sm font-medium text-slate-700">{{param.label}}</span><textarea name="{{param.name}}" rows="4" placeholder="{{param.placeholder}}" class="wp-t-field pointer-events-none w-full px-3 py-2"></textarea></label></div>`
  },
  {
    id: 'basic-select',
    name: '下拉选择',
    group: 'form',
    category: '表单',
    scopeClass: scope('basic-select'),
    version: '1.0.0',
    params: [text('label', '字段名', '选择方案'), text('name', '字段名 name', 'plan')],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-4"><label class="mx-auto block max-w-screen-sm"><span class="mb-1 block text-sm font-medium text-slate-700">{{param.label}}</span><select name="{{param.name}}" class="wp-t-field pointer-events-none w-full px-3 py-2"><option>选项一</option><option>选项二</option><option>选项三</option></select></label></div>`
  },
  {
    id: 'basic-checkbox',
    name: '复选框',
    group: 'form',
    category: '表单',
    scopeClass: scope('basic-checkbox'),
    version: '1.0.0',
    params: [text('label', '选项文字', '同意服务条款'), text('name', '字段名 name', 'agree')],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-3"><label class="mx-auto flex max-w-screen-sm items-center gap-2"><input type="checkbox" name="{{param.name}}" class="pointer-events-none h-4 w-4 rounded border border-slate-300 text-teal-600"><span class="text-sm text-slate-700">{{param.label}}</span></label></div>`
  },
  {
    id: 'basic-radio',
    name: '单选组',
    group: 'form',
    category: '表单',
    scopeClass: scope('basic-radio'),
    version: '1.0.0',
    params: [text('label', '组名', '套餐'), text('name', '字段名 name', 'plan')],
    slots: [],
    styleCss: '',
    templateHtml: `<div class="px-6 py-4"><div class="mx-auto block max-w-screen-sm"><span class="mb-2 block text-sm font-medium text-slate-700">{{param.label}}</span><label class="mb-2 flex items-center gap-2"><input type="radio" name="{{param.name}}" class="pointer-events-none h-4 w-4 border border-slate-300 text-teal-600"><span class="text-sm text-slate-700">选项一</span></label><label class="flex items-center gap-2"><input type="radio" name="{{param.name}}" class="pointer-events-none h-4 w-4 border border-slate-300 text-teal-600"><span class="text-sm text-slate-700">选项二</span></label></div></div>`
  }
];
