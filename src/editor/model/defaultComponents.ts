/**
 * 默认基础组件（对应 GrapesJS 的 Basic blocks）。
 *
 * 与旧 `basicComponents.ts` 的区别：
 * - 不再有片段参数（params）和 slot，插入时直接把 `templateHtml` 展开成普通节点；
 * - 每个块都是一个已注册的 Component 类型，只有注册过的类型才能拖拽 / 被拖入；
 * - 布局容器显式声明 `capabilities.droppable = true`，文本、图片等叶子节点不能接收子节点。
 */
import { componentTypes, type ComponentTypeDefinition, type ComponentTypeRegistry } from './components';

const imgPlaceholder =
  'data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%271200%27 height=%27720%27 viewBox=%270 0 1200 720%27%3E%3Crect width=%271200%27 height=%27720%27 fill=%27%23e2e8f0%27/%3E%3Cpath d=%27M240 540l220-260 170 190 130-150 200 220z%27 fill=%27%23cbd5e1%27/%3E%3Ccircle cx=%27860%27 cy=%27220%27 r=%2758%27 fill=%27%23cbd5e1%27/%3E%3C/svg%3E';

const icon = (body: string) =>
  `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const ICONS = {
  oneColumn: icon('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
  twoColumns: icon('<rect x="3" y="5" width="8" height="14" rx="1.5"/><rect x="13" y="5" width="8" height="14" rx="1.5"/>'),
  threeColumns: icon('<rect x="2.5" y="5" width="5.5" height="14" rx="1.2"/><rect x="9.2" y="5" width="5.5" height="14" rx="1.2"/><rect x="15.9" y="5" width="5.5" height="14" rx="1.2"/>'),
  columns37: icon('<rect x="3" y="5" width="6" height="14" rx="1.5"/><rect x="11" y="5" width="10" height="14" rx="1.5"/>'),
  section: icon('<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="12" width="18" height="8" rx="1.5"/>'),
  divider: icon('<path d="M4 12h16"/><path d="M8 8l4-4 4 4M8 16l4 4 4-4"/>'),
  heading: icon('<path d="M5 6v12M15 6v12M5 12h10"/>'),
  text: icon('<path d="M5 7h14M5 12h10M5 17h13"/>'),
  link: icon('<path d="M9 15l6-6"/><path d="M7 17a4 4 0 010-6l2-2M17 7a4 4 0 010 6l-2 2"/>'),
  linkBox: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 13l2 2 3-4"/>'),
  image: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M4 17l6-7 5 5 3-3 4 5"/><circle cx="16" cy="8" r="2"/>'),
  imageBox: icon('<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="6" y="6" width="12" height="8" rx="1"/><path d="M6 18h12"/>'),
  video: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>'),
  map: icon('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>'),
  iconStar: icon('<path d="M12 3l2.6 5.6 6 .9-4.4 4.3 1 6.2-5.2-2.9-5.2 2.9 1-6.2L3.4 9.5l6-.9z"/>')
};

interface BasicBlock extends ComponentTypeDefinition {
  block: NonNullable<ComponentTypeDefinition['block']>;
}

const BASIC_BLOCKS: BasicBlock[] = [
  {
    id: 'basic-1-column',
    label: '1 Column',
    block: { category: 'basic', group: '布局', order: 0, icon: ICONS.oneColumn },
    templateHtml:
      '<section class="px-6 py-12"><div class="wp-col mx-auto flex max-w-screen-lg flex-col gap-6"></div></section>',
    capabilities: { droppable: true }
  },
  {
    id: 'basic-2-columns',
    label: '2 Columns',
    block: { category: 'basic', group: '布局', order: 1, icon: ICONS.twoColumns },
    templateHtml:
      '<section class="px-6 py-12"><div class="mx-auto grid max-w-screen-lg grid-cols-1 gap-6 md:grid-cols-2"><div class="wp-col flex flex-col gap-4"></div><div class="wp-col flex flex-col gap-4"></div></div></section>',
    capabilities: { droppable: true }
  },
  {
    id: 'basic-3-columns',
    label: '3 Columns',
    block: { category: 'basic', group: '布局', order: 2, icon: ICONS.threeColumns },
    templateHtml:
      '<section class="px-6 py-12"><div class="mx-auto grid max-w-screen-lg grid-cols-1 gap-6 md:grid-cols-3"><div class="wp-col flex flex-col gap-4"></div><div class="wp-col flex flex-col gap-4"></div><div class="wp-col flex flex-col gap-4"></div></div></section>',
    capabilities: { droppable: true }
  },
  {
    id: 'basic-2-columns-3-7',
    label: '2 Columns 3/7',
    block: { category: 'basic', group: '布局', order: 3, icon: ICONS.columns37 },
    templateHtml:
      '<section class="px-6 py-12"><div class="mx-auto grid max-w-screen-lg grid-cols-1 gap-6 md:grid-cols-7"><div class="wp-col flex flex-col gap-4 md:col-span-2"></div><div class="wp-col flex flex-col gap-4 md:col-span-5"></div></div></section>',
    capabilities: { droppable: true }
  },
  {
    id: 'basic-section',
    label: 'Section',
    block: { category: 'basic', group: '布局', order: 4, icon: ICONS.section },
    templateHtml:
      '<section class="px-6 py-16"><div class="wp-col mx-auto flex max-w-screen-lg flex-col gap-6"></div></section>',
    capabilities: { droppable: true }
  },
  {
    id: 'basic-divider',
    label: 'Divider',
    block: { category: 'basic', group: '布局', order: 5, icon: ICONS.divider },
    templateHtml:
      '<hr class="mx-auto my-10 w-full max-w-screen-lg border-0 border-t wp-t-line">'
  },
  {
    id: 'basic-heading',
    label: 'Heading',
    block: { category: 'basic', group: '文字', order: 6, icon: ICONS.heading },
    templateHtml: '<h2 class="text-3xl font-semibold tracking-tight wp-t-ink">Heading</h2>'
  },
  {
    id: 'basic-text',
    label: 'Text',
    block: { category: 'basic', group: '文字', order: 7, icon: ICONS.text },
    templateHtml: '<p class="max-w-2xl leading-7 wp-t-ink-muted">Text</p>'
  },
  {
    id: 'basic-link',
    label: 'Link',
    block: { category: 'basic', group: '文字', order: 8, icon: ICONS.link },
    templateHtml:
      '<a href="#" class="inline-flex items-center gap-1 text-sm font-medium wp-t-link ">Link</a>'
  },
  {
    id: 'basic-link-box',
    label: 'Link Box',
    block: { category: 'basic', group: '文字', order: 9, icon: ICONS.linkBox },
    templateHtml:
      '<a href="#" class="flex items-center justify-between gap-4 rounded-lg border wp-t-line p-5 wp-t-ink "><span class="font-medium">Link Box</span><span aria-hidden="true">→</span></a>'
  },
  {
    id: 'basic-image-block',
    label: 'Image',
    block: { category: 'basic', group: '媒体', order: 10, icon: ICONS.image },
    templateHtml: `<img src="${imgPlaceholder}" alt="Image" class="w-full rounded-lg object-cover">`
  },
  {
    id: 'basic-image-box',
    label: 'Image Box',
    block: { category: 'basic', group: '媒体', order: 11, icon: ICONS.imageBox },
    templateHtml: `<figure class="overflow-hidden rounded-lg border wp-t-line"><img src="${imgPlaceholder}" alt="Image" class="w-full object-cover"><figcaption class="px-4 py-3 text-sm wp-t-ink-muted">Image Box</figcaption></figure>`
  },
  {
    id: 'basic-video',
    label: 'Video',
    block: { category: 'basic', group: '媒体', order: 12, icon: ICONS.video },
    templateHtml: '<video class="w-full rounded-lg bg-slate-900" controls></video>'
  },
  {
    id: 'basic-map',
    label: 'Map',
    block: { category: 'basic', group: '媒体', order: 13, icon: ICONS.map },
    templateHtml:
      '<iframe class="h-64 w-full rounded-lg border-0" src="https://www.openstreetmap.org/export/embed.html?bbox=115.8%2C28.6%2C115.95%2C28.75&amp;layer=mapnik" title="Map" loading="lazy"></iframe>'
  },
  {
    id: 'basic-icon',
    label: 'Icon',
    block: { category: 'basic', group: '文字', order: 14, icon: ICONS.iconStar },
    templateHtml:
      '<span class="inline-flex h-12 w-12 items-center justify-center rounded-full wp-t-tint text-xl wp-t-link" aria-hidden="true">★</span>'
  }
];

/** 通用元素类型：让“普通 HTML 节点”也进入注册表，从而获得拖拽 / 删除 / 复制能力 */
const ELEMENT_TYPES: Array<{
  id: string;
  label: string;
  tags: string[];
  droppable?: boolean;
}> = [
  { id: 'container', label: '容器', tags: ['div'], droppable: true },
  { id: 'section', label: '区块', tags: ['section', 'header', 'footer', 'main', 'article', 'aside'], droppable: true },
  { id: 'grid', label: '网格', tags: ['nav'], droppable: true },
  { id: 'list', label: '列表', tags: ['ul', 'ol'], droppable: true },
  { id: 'list-item', label: '列表项', tags: ['li'], droppable: true },
  { id: 'heading', label: '标题', tags: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] },
  { id: 'text', label: '文本', tags: ['p', 'blockquote', 'figcaption'] },
  { id: 'inline-text', label: '行内文本', tags: ['span', 'strong', 'em', 'small'] },
  { id: 'link', label: '链接', tags: ['a'] },
  { id: 'image', label: '图片', tags: ['img'] },
  { id: 'figure', label: '图框', tags: ['figure'], droppable: true },
  { id: 'video', label: '视频', tags: ['video'] },
  { id: 'map', label: '地图', tags: ['iframe'] },
  { id: 'divider', label: '分隔线', tags: ['hr'] },
  { id: 'button', label: '按钮', tags: ['button'] },
  { id: 'form-field', label: '表单控件', tags: ['input', 'textarea', 'select', 'label'] },
  { id: 'svg', label: '图标', tags: ['svg'] }
];

function registerElementTypes(registry: ComponentTypeRegistry): void {
  for (const spec of ELEMENT_TYPES) {
    registry.register(
      {
        id: spec.id,
        label: spec.label,
        isComponent: (node) => spec.tags.includes(node.tag),
        capabilities: { droppable: spec.droppable ?? false }
      },
      { builtin: true }
    );
  }
}

/** 把内置元素类型与基础块灌进一份注册表（编辑器各自一份，模块加载时也给默认实例灌一遍） */
export function registerDefaultComponents(registry: ComponentTypeRegistry): void {
  registerElementTypes(registry);
  for (const block of BASIC_BLOCKS) registry.register(block, { builtin: true });
}

registerDefaultComponents(componentTypes);

/** 已注册的 Blocks（按 block.order 排序） */
export function componentBlocks(registry: ComponentTypeRegistry = componentTypes): ComponentTypeDefinition[] {
  return registry
    .list()
    .filter((type) => type.block)
    .sort((a, b) => (a.block?.order ?? 100) - (b.block?.order ?? 100));
}



