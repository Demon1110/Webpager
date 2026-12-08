/**
 * 界面图标（内联 SVG）。
 *
 * 从 `app.ts` 搬出来的原因：视图模块化之后，顶栏、片段库、悬浮工具条
 * 都要用同一批图标，放在编排层只会让每个视图反向依赖 `app.ts`。
 */
export const ICON = {
  undo: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/></svg>`,
  redo: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/></svg>`,
  upload: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>`,
  download: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/></svg>`,
  target: `<svg class="wp-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`,
  package: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>`,
  paste: `<svg class="wp-icon" viewBox="0 0 24 24"><rect x="7" y="4" width="10" height="16" rx="2"/><path d="M9 4h6v3H9z"/><path d="M10 12h4M10 16h4"/></svg>`,
  trash: `<svg class="wp-icon" viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></svg>`
} as const;

export type IconName = keyof typeof ICON;