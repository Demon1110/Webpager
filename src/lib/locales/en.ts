/**
 * 英文文案包入口（`@demon1110/webpager/locales/en`）。
 *
 * 主包只带 `zh-CN`，英文按需引入 —— 中文宿主不必为它付约 30 KB：
 *
 * ```ts
 * import { createEditor } from '@demon1110/webpager';
 * import en from '@demon1110/webpager/locales/en';
 *
 * createEditor('#editor', { locale: 'en-US', messages: { 'en-US': en } });
 * ```
 *
 * 默认导出就是纯数据对象，宿主也可以自己改几条再传：
 * `{ ...en, header: { ...en.header, undo: 'Back' } }`。
 */
import type { Messages } from '../../editor/core/i18n';
import { EN_MESSAGES } from '../../editor/i18n/locales/en';

/** 英文（`en-US`）文案包：命名空间键 + 中文原文键两套并存 */
export const messages: Messages = EN_MESSAGES;

/** 方便 `messages: { [EN_LOCALE]: en }` 时少写一次字符串 */
export const EN_LOCALE = 'en-US';

export default EN_MESSAGES;