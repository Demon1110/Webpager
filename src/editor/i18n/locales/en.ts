/**
 * 英文文案包（**不打包进主包**，`@demon1110/webpager/locales/en` 单独入口）。
 *
 * 两套键并存：
 * - 命名空间键（`header.undo`）—— 结构化文案；
 * - 中文原文即键（`删除节点`）—— gettext msgid 风格，见 `../en-ui.ts`。
 *
 * 主包只带 `zh-CN`：中文宿主不必为英文付出约 30 KB 体积；
 * 英文宿主写 `createEditor(el, { locale: 'en-US', messages: { 'en-US': EN_MESSAGES } })`。
 */
import type { Messages } from '../../core/i18n';
import { EN_UI, EN_UI_MORE } from '../en-ui';

const EN_BASE: Messages = {
  header: {
    undo: 'Undo',
    redo: 'Redo',
    clearPage: 'Clear page content',
    clearConfirmTitle: 'Clear all content on this page?',
    clearConfirmHint: 'You can restore it with Undo',
    clearConfirmAction: 'Clear',
    cancel: 'Cancel',
    exportProject: 'Export project',
    exportSite: 'Export site',
    importProject: 'Import project',
    pasteFragment: 'Paste snippet',
    fingerprint: 'Fingerprint',
    saved: 'Saved',
    editing: 'Editing',
    saving: 'Saving…',
    memoryOnly: 'Memory only',
    degraded: 'Saved · fallback copy',
    saveFailed: 'Save failed · memory only'
  },
  rail: {
    title: 'Snippets',
    search: 'Search snippets',
    searchPlaceholder: 'Search snippets…',
    paste: 'Paste HTML as snippet',
    panelsAria: 'Left panels'
  },
  layout: {
    resizeRail: 'Resize left panel',
    resizeRailHint: 'Drag to resize the left panel; arrow keys also work',
    resizeInspector: 'Resize inspector',
    resizeInspectorHint: 'Drag to resize the inspector; arrow keys also work'
  },
  tabs: {
    page: 'Page',
    theme: 'Theme',
    element: 'Element',
    props: 'Props',
    aria: 'Inspector tabs'
  },
  tabHints: {
    page: 'Title, path and site navigation',
    theme: 'Global colors, body, headings, buttons and links',
    element: 'Styles, classes and content of the selected node',
    props: 'HTML attributes of the selected node: href, alt, data-*, aria-*'
  },
  section: {
    nav: 'Site navigation',
    pageSettings: 'Page settings',
    styleSet: 'Style sheets',
    styleSetCount: 'page {page} / global {global}',
    layers: 'Layers',
    classes: 'Classes · Tailwind',
    css: 'Styles · CSS',
    cssCount: '{count} set',
    attrs: 'Attributes',
    text: 'Text content',
    fragmentParams: 'Fragment params',
    fragmentEmpty: 'No params',
    responsiveHidden: 'Responsive hidden',
    quickStyle: 'Quick styles · spacing / radius / color',
    image: 'Image',
    motion: 'Entrance motion',
    more: 'More',
    customProps: 'Custom properties',
    otherProps: 'Other properties',
    inherited: 'inherited {value}'
  },
  theme: {
    presets: 'Palettes',
    scheme: 'Color scheme',
    colors: 'Colors',
    body: 'Body',
    dark: 'Dark mode',
    headings: 'Headings',
    buttons: 'Buttons',
    links: 'Links',
    borders: 'Borders'
  },
  page: {
    title: 'Page title',
    path: 'Site path',
    pages: '{count} pages',
    delete: 'Delete page',
    untitled: 'Untitled page'
  },
  status: {
    ready: 'Ready'
  }
};

export const EN_MESSAGES: Messages = { ...EN_BASE, ...EN_UI, ...EN_UI_MORE };
