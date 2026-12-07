import { describe, expect, it } from 'vitest';
import { ruleForClass } from '../src/editor/tailwind/runtime';

/** 粘贴一段 Tailwind 标记时最常见的一批类名，必须全部能生成规则 */
const MUST_RESOLVE = [
  'flex',
  'grid',
  'inline-flex',
  'hidden',
  'relative',
  'absolute',
  'items-center',
  'justify-between',
  'justify-center',
  'gap-4',
  'gap-x-2',
  'gap-y-6',
  'p-6',
  'px-4',
  'py-3',
  'pt-2',
  'm-4',
  'mx-auto',
  'mt-auto',
  'space-y-6',
  'space-x-4',
  'w-full',
  'w-1/2',
  'w-1/3',
  'w-2/3',
  'w-64',
  'h-12',
  'h-full',
  'min-h-screen',
  'max-w-7xl',
  'max-w-2xl',
  'rounded',
  'rounded-lg',
  'rounded-xl',
  'rounded-full',
  'rounded-t-lg',
  'border',
  'border-2',
  'border-t',
  'border-t-2',
  'border-gray-200',
  'border-b-2',
  'bg-white',
  'bg-slate-50',
  'bg-teal-600',
  'bg-black/50',
  'bg-gradient-to-r',
  'from-teal-500',
  'to-cyan-500',
  'text-sm',
  'text-3xl',
  'text-5xl',
  'text-slate-900',
  'text-white',
  'font-semibold',
  'font-bold',
  'leading-relaxed',
  'leading-6',
  'tracking-wide',
  'uppercase',
  'text-center',
  'truncate',
  'line-clamp-2',
  'underline',
  'shadow',
  'shadow-lg',
  'opacity-75',
  'transition',
  'duration-300',
  'ease-in-out',
  'translate-x-1/2',
  'scale-105',
  'rotate-3',
  'overflow-hidden',
  'object-cover',
  'z-10',
  'cursor-pointer',
  'select-none',
  'ring-2',
  'ring-teal-500',
  'outline-none',
  'aspect-video',
  'grid-cols-3',
  'col-span-2',
  'row-span-2',
  'order-2',
  'divide-y',
  'divide-gray-200',
  'hover:bg-teal-700',
  'hover:text-white',
  'focus:outline-none',
  'active:scale-95',
  'group-hover:text-teal-600',
  'md:grid-cols-3',
  'md:px-8',
  'md:text-5xl',
  'lg:flex',
  'xl:gap-8',
  'sm:hidden',
  'max-md:flex-col',
  'dark:bg-slate-900',
  'first:mt-0',
  'odd:bg-slate-50',
  '-mt-4',
  '-translate-x-1/2',
  '-top-2',
  'text-[13px]',
  'w-[37%]',
  'bg-[#0d9488]',
  'p-[13px]',
  '!mt-0',
  'container',
  'sr-only',
  'list-none'
];

describe('Tailwind 运行时覆盖', () => {
  it('常见类名全部能生成规则', () => {
    const missing = MUST_RESOLVE.filter((raw) => ruleForClass(raw) === null);
    expect(missing, `无法生成规则的类名：${missing.join(' ')}`).toEqual([]);
  });

  it('间距与负值取值正确', () => {
    expect(ruleForClass('p-6')).toContain('padding: 24px;');
    expect(ruleForClass('px-4')).toContain('padding-left: 16px;');
    expect(ruleForClass('-mt-4')).toContain('margin-top: -16px;');
    expect(ruleForClass('space-y-6')).toContain('margin-top: 24px;');
    expect(ruleForClass('space-y-6')).toContain('> :not([hidden]) ~ :not([hidden])');
  });

  it('比例宽度与任意值', () => {
    expect(ruleForClass('w-1/2')).toContain('width: 50%;');
    expect(ruleForClass('w-1/3')).toContain('width: 33.333333%;');
    expect(ruleForClass('w-[37%]')).toContain('width: 37%;');
    expect(ruleForClass('text-[13px]')).toContain('font-size: 13px;');
    expect(ruleForClass('bg-[#0d9488]')).toContain('background-color: #0d9488;');
  });

  it('颜色带透明度', () => {
    expect(ruleForClass('bg-black/50')).toContain('background-color: #00000080;');
    expect(ruleForClass('text-slate-900')).toContain('color: #0f172a;');
  });

  it('hover / 断点变体生成正确选择器与媒体查询', () => {
    const hover = ruleForClass('hover:bg-teal-700')!;
    expect(hover).toContain('.hover\\:bg-teal-700:hover');
    expect(hover).not.toContain(' :hover');

    const md = ruleForClass('md:grid-cols-3')!;
    expect(md).toContain('@media (min-width: 768px)');
    expect(md).toContain('grid-template-columns: repeat(3, minmax(0, 1fr));');

    const group = ruleForClass('group-hover:text-white')!;
    expect(group).toContain('.group:hover .group-hover\\:text-white');
  });

  it('阴影 / 环 / 渐变组合', () => {
    expect(ruleForClass('shadow-lg')).toContain('box-shadow: 0 10px 15px');
    expect(ruleForClass('ring-2')).toContain('0 0 0 2px');
    expect(ruleForClass('ring-teal-500')).toContain('--wp-ring-color: #14b8a6;');
    expect(ruleForClass('bg-gradient-to-r')).toContain('--wp-grad-dir: to right;');
  });

  it('container 产出基础宽度与五档媒体查询', () => {
    const css = ruleForClass('container')!;
    expect(css).toContain('.container { width: 100%;');
    expect((css.match(/@media/g) ?? []).length).toBe(5);
  });

  it('canvas 模式把断点翻成预览档门槛', () => {
    const md = ruleForClass('md:grid-cols-3', 'canvas')!;
    expect(md).toContain('.wp-canvas[data-wp-bp="md"] .md\\:grid-cols-3');
    expect(md).toContain('.wp-canvas[data-wp-bp="xl"]');
    expect(md).not.toContain('.wp-canvas[data-wp-bp="sm"]');
    expect(md).not.toContain('@media');

    const max = ruleForClass('max-md:flex-col', 'canvas')!;
    expect(max).toContain('.wp-canvas[data-wp-bp="sm"]');
    expect(max).not.toContain('.wp-canvas[data-wp-bp="md"]');

    // 自适应（无档）按桌面处理：min-width 规则照常生效
    expect(md).toContain('.wp-canvas:not([data-wp-bp])');
  });

  it('dark: 走 class 策略（:is(.dark *)），print 仍是媒体查询', () => {
    const dark = ruleForClass('dark:bg-slate-900', 'canvas')!;
    // Tailwind darkMode:'class'：只要祖先链上有 .dark 就生效，导出与画布的规则完全一致
    expect(dark).toContain(':is(.dark *)');
    expect(dark).not.toContain('prefers-color-scheme');
    // dark 不是宽度档，规则不再套画布断档前缀：靠祖先 .dark 自己门控，画布与站点同一条
    expect(dark).not.toContain('.wp-canvas');

    const exported = ruleForClass('dark:bg-slate-900', 'export')!;
    expect(exported).toContain(':is(.dark *)');
    expect(exported).not.toContain('@media');

    const print = ruleForClass('print:hidden', 'canvas')!;
    expect(print).toContain('@media print');
  });

  it('栅格列跨度不重复拼接', () => {
    expect(ruleForClass('col-span-2')).toContain('grid-column: span 2 / span 2;');
    expect(ruleForClass('row-span-3')).toContain('grid-row: span 3 / span 3;');
    expect(ruleForClass('col-span-full')).toContain('grid-column: 1 / -1;');
  });

  it('!important 与不产无效声明', () => {
    expect(ruleForClass('!mt-0')).toContain('margin-top: 0px !important;');
    expect(ruleForClass('w-1/')).toBeNull();
    expect(ruleForClass('text-unknown-value')).toBeNull();
  });
});
