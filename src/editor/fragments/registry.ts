/**
 * 内置片段（§5.10）：基线 8 个。
 * 死线压缩时最低 6 个：删 image-text 与 text-block。
 * `scopeClass` 由构建期脚本按目录内容生成，这里先用固定占位值。
 */
import type { FragmentManifest, SlotSpec } from '../model/types';
import { BASIC_COMPONENTS } from './basicComponents';
import { fragmentFromRecord } from './createFromHtml';
import type { CustomFragmentRecord } from './customStore';

export { BASIC_COMPONENTS };

export interface BuiltinFragment extends FragmentManifest {
  templateHtml: string;
  styleCss: string;
  scriptJs?: string;
}

const scope = (id: string): string => `wp-f-${id}-a1b2c3d4`;

const slot = (name: string, label: string, allowedGroups: string[], maxItems = 6, required = false): SlotSpec => ({
  name,
  label,
  allowedGroups,
  maxItems,
  required
});

export const BUILTIN_FRAGMENTS: BuiltinFragment[] = [
  {
    id: 'site-header',
    name: '顶部导航',
    group: 'nav',
    scopeClass: scope('site-header'),
    version: '1.0.0',
    params: [
      { key: 'title', label: '站点名', type: 'text', required: true, maxLength: 20, default: '我的站点' },
      { key: 'cta', label: '按钮文案', type: 'text', required: false, maxLength: 8, default: '联系我们' }
    ],
    slots: [],
    templateHtml: `<header class="w-full bg-white border-b border-teal-100">
  <div class="mx-auto flex max-w-screen-xl items-center justify-between gap-6 px-6 py-4">
    <a href="/" class="text-xl font-bold tracking-tight text-teal-900">{{param.title}}</a>
    <nav data-wp-nav="inline" class="hidden items-center gap-8 md:flex"></nav>
    <a href="#" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800">{{param.cta}}</a>
  </div>
</header>`,
    styleCss: ''
  },
  {
    id: 'hero-banner',
    name: '主视觉',
    group: 'content',
    scopeClass: scope('hero-banner'),
    version: '1.0.0',
    params: [
      { key: 'eyebrow', label: '眉标', type: 'text', required: false, maxLength: 16, default: '全新版本' },
      { key: 'title', label: '主标题', type: 'text', required: true, maxLength: 40, default: '把想法拖进画布' },
      { key: 'body', label: '正文', type: 'richText', required: false, default: '不写代码，用片段拼出完整门户。' }
    ],
    slots: [],
    templateHtml: `<section class="w-full bg-teal-50">
  <div class="mx-auto max-w-screen-xl px-6 py-24 text-center">
    <p class="mb-4 inline-block rounded-full bg-teal-100 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-teal-800">{{param.eyebrow}}</p>
    <h1 class="mx-auto max-w-3xl text-4xl font-bold leading-tight tracking-tight text-teal-950">{{param.title}}</h1>
    <p class="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-600">{{param.body}}</p>
    <div class="mt-10 flex flex-wrap items-center justify-center gap-4">
      <a href="#" class="rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800">开始了解</a>
      <a href="#" class="rounded-lg border border-teal-300 px-6 py-3 text-sm font-semibold text-teal-800 transition-colors hover:bg-teal-100">预约演示</a>
    </div>
  </div>
</section>`,
    styleCss: ''
  },
  {
    id: 'feature-cards',
    name: '特性卡片',
    group: 'content',
    scopeClass: scope('feature-cards'),
    version: '1.0.0',
    params: [{ key: 'count', label: '卡片数', type: 'number', required: true, min: 1, max: 6, default: 3 }],
    slots: [slot('items', '卡片内容', [], 6)],
    templateHtml: `<section class="w-full bg-white">
  <div class="mx-auto max-w-screen-xl px-6 py-20">
    <h2 class="text-2xl font-bold tracking-tight text-teal-950">核心能力</h2>
    <div class="mt-10 grid gap-6 md:grid-cols-3">
      <div class="rounded-xl border border-teal-100 bg-white p-6 transition-colors hover:border-teal-300">
        <h3 class="text-base font-semibold text-teal-900">拖拽拼装</h3>
        <p class="mt-2 text-sm leading-relaxed text-slate-600">片段直接拖进画布，落点自动吸附。</p>
      </div>
      <div class="rounded-xl border border-teal-100 bg-white p-6 transition-colors hover:border-teal-300">
        <h3 class="text-base font-semibold text-teal-900">Tailwind 原生</h3>
        <p class="mt-2 text-sm leading-relaxed text-slate-600">粘贴 Tailblocks 片段即可用，类名不改写。</p>
      </div>
      <div class="rounded-xl border border-teal-100 bg-white p-6 transition-colors hover:border-teal-300">
        <h3 class="text-base font-semibold text-teal-900">静态导出</h3>
        <p class="mt-2 text-sm leading-relaxed text-slate-600">一键导出 zip，CSS 快照与画布一致。</p>
      </div>
    </div>
    <slot name="items"></slot>
  </div>
</section>`,
    styleCss: ''
  },
  {
    id: 'image-text',
    name: '图文区块',
    group: 'content',
    scopeClass: scope('image-text'),
    version: '1.0.0',
    params: [
      { key: 'title', label: '标题', type: 'text', required: true, maxLength: 24, default: '所见即所得' },
      { key: 'body', label: '正文', type: 'richText', required: false, default: '画布即产物，样式不漂移。' }
    ],
    slots: [slot('media', '图片位', [], 1)],
    templateHtml: `<section class="w-full bg-teal-50">
  <div class="mx-auto grid max-w-screen-xl items-center gap-12 px-6 py-20 md:grid-cols-2">
    <div>
      <h2 class="text-3xl font-bold tracking-tight text-teal-950">{{param.title}}</h2>
      <p class="mt-4 text-base leading-relaxed text-slate-600">{{param.body}}</p>
    </div>
    <div class="overflow-hidden rounded-2xl border border-teal-100 bg-white">
      <slot name="media"></slot>
    </div>
  </div>
</section>`,
    styleCss: ''
  },
  {
    id: 'text-block',
    name: '文本块',
    group: 'content',
    scopeClass: scope('text-block'),
    version: '1.0.0',
    params: [{ key: 'body', label: '正文', type: 'richText', required: true, default: '在这里写一段正文。' }],
    slots: [],
    templateHtml: `<section class="w-full bg-white">
  <div class="mx-auto max-w-3xl px-6 py-16 text-base leading-relaxed text-slate-700">
    <p>{{param.body}}</p>
  </div>
</section>`,
    styleCss: ''
  },
  {
    id: 'carousel',
    name: '轮播',
    group: 'content',
    scopeClass: scope('carousel'),
    version: '1.0.0',
    params: [{ key: 'autoplay', label: '自动播放', type: 'boolean', required: false, default: true }],
    slots: [slot('slides', '幻灯片', [], 8, true)],
    templateHtml: `<section class="w-full bg-teal-950">
  <div class="mx-auto max-w-screen-xl px-6 py-16">
    <div data-wp-carousel class="relative overflow-hidden rounded-2xl">
      <div class="flex transition-transform duration-300">
        <div class="w-full shrink-0 bg-teal-800 p-16 text-center text-2xl font-semibold text-white">第一屏</div>
        <div class="w-full shrink-0 bg-teal-700 p-16 text-center text-2xl font-semibold text-white">第二屏</div>
      </div>
    </div>
    <slot name="slides"></slot>
  </div>
</section>`,
    styleCss: '',
    scriptJs:
      "document.querySelectorAll('[data-wp-carousel]').forEach(function (root) { var i = 0; var track = root.querySelector('div'); var n = track.children.length; setInterval(function () { i = (i + 1) % n; track.style.transform = 'translateX(' + (-100 * i) + '%)'; }, 4000); });"
  },
  {
    id: 'mobile-drawer',
    name: '移动端抽屉',
    group: 'nav',
    scopeClass: scope('mobile-drawer'),
    version: '1.0.0',
    params: [{ key: 'title', label: '标题', type: 'text', required: false, maxLength: 12, default: '菜单' }],
    slots: [slot('items', '菜单项', ['inline'], 10)],
    templateHtml: `<div class="w-full border-b border-teal-100 bg-white md:hidden">
  <button data-wp-drawer class="flex w-full items-center justify-between px-6 py-4 text-sm font-semibold text-teal-900">{{param.title}}<span aria-hidden="true">≡</span></button>
  <div data-wp-drawer-panel class="hidden border-t border-teal-100 py-2">
    <div data-wp-nav="drawer"></div>
    <slot name="items"></slot>
  </div>
</div>`,
    styleCss: '',
    scriptJs:
      "document.querySelectorAll('[data-wp-drawer]').forEach(function (btn) { btn.addEventListener('click', function () { var panel = btn.parentElement.querySelector('[data-wp-drawer-panel]'); panel.classList.toggle('hidden'); }); });"
  },
  {
    id: 'site-footer',
    name: '页脚',
    group: 'nav',
    scopeClass: scope('site-footer'),
    version: '1.0.0',
    params: [
      { key: 'title', label: '站点名', type: 'text', required: true, maxLength: 20, default: '我的站点' },
      { key: 'note', label: '备注', type: 'text', required: false, maxLength: 40, default: '保留所有权利' }
    ],
    slots: [],
    templateHtml: `<footer class="w-full bg-teal-950">
  <div class="mx-auto flex max-w-screen-xl flex-col gap-6 px-6 py-10">
    <div class="flex flex-wrap items-center justify-between gap-4 text-sm text-teal-200">
      <span class="font-semibold text-white">{{param.title}}</span>
      <span>{{param.note}}</span>
    </div>
    <nav data-wp-nav="stack" class="flex flex-wrap gap-6"></nav>
  </div>
</footer>`,
    styleCss: ''
  }
];

export const MINIMUM_FRAGMENT_IDS = ['site-header', 'hero-banner', 'feature-cards', 'carousel', 'mobile-drawer', 'site-footer'];

/** 自建片段（运行时注册，不参与构建期校验） */
let customFragments: BuiltinFragment[] = [];

export function setCustomFragments(records: CustomFragmentRecord[]): void {
  customFragments = records.map(fragmentFromRecord);
}

export function getCustomFragments(): BuiltinFragment[] {
  return customFragments;
}

export function allFragments(): BuiltinFragment[] {
  return [...BUILTIN_FRAGMENTS, ...BASIC_COMPONENTS, ...customFragments];
}

export function fragmentIds(): Set<string> {
  return new Set(allFragments().map((fragment) => fragment.id));
}

export function getFragment(id: string): BuiltinFragment | null {
  return allFragments().find((fragment) => fragment.id === id) ?? null;
}

export function fragmentsCss(): string {
  return allFragments()
    .map((fragment) => fragment.styleCss)
    .filter(Boolean)
    .join('\n');
}
