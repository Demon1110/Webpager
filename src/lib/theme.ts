/**
 * 设计令牌的运行时入口：`TOKENS`（元数据表）、`applyTheme()`（运行时覆盖）、`readTheme()`。
 *
 * 为什么令牌要有代码侧的元数据：光有 `tokens.css` 的话，宿主想知道「能改哪些变量、
 * 默认值是多少」只能去读 CSS；主题编辑器、可视化配置、文档站点都需要这张表。
 * 表里也只放**真正会被样式的变量**，加了变量忘了在这里登记会被
 * `tests/tokens.test.ts` 抓到（该测试同时校验 CSS 与表一一对应）。
 */

export interface TokenMeta {
  /** CSS 自定义属性名，如 `--wp-primary` */
  name: string;
  /** 默认值（与 tokens.css 保持一致） */
  value: string;
  /** 分组，用于文档与主题编辑器分栏 */
  group: 'color' | 'space' | 'radius' | 'font' | 'layout';
  /** 一句话说明：这个令牌会影响什么 */
  description: string;
}

export const TOKENS: readonly TokenMeta[] = [
  { name: '--wp-primary', value: '#0f766e', group: 'color', description: '主色：选中框、主按钮、链接、焦点环' },
  { name: '--wp-primary-strong', value: '#115e59', group: 'color', description: '主色加深：悬停态、等宽文本强调' },
  { name: '--wp-on-primary', value: '#ffffff', group: 'color', description: '主色之上的文字色' },
  { name: '--wp-secondary', value: '#14b8a6', group: 'color', description: '次要强调：悬停虚线框、辅助标记' },
  { name: '--wp-accent', value: '#ea580c', group: 'color', description: '强调色：拖拽落点、警示型徽标' },
  { name: '--wp-bg', value: '#f0fdfa', group: 'color', description: '编辑器底色' },
  { name: '--wp-fg', value: '#134e4a', group: 'color', description: '编辑器正文色' },
  { name: '--wp-card', value: '#ffffff', group: 'color', description: '卡片 / 面板 / 弹窗底色' },
  { name: '--wp-muted', value: '#e8f1f4', group: 'color', description: '弱化底色：缩略图底、分组头' },
  { name: '--wp-muted-fg', value: '#475569', group: 'color', description: '弱化文字：说明、占位、角标' },
  { name: '--wp-border', value: '#99f6e4', group: 'color', description: '主边框色：面板、卡片、选中框' },
  { name: '--wp-border-soft', value: '#e2e8f0', group: 'color', description: '分隔线、次级边框' },
  { name: '--wp-danger', value: '#dc2626', group: 'color', description: '危险色：删除、错误报告' },
  { name: '--wp-warn', value: '#b45309', group: 'color', description: '警告色：校验提示' },
  { name: '--wp-ring', value: '#0f766e', group: 'color', description: '键盘焦点环颜色' },
  { name: '--wp-space-1', value: '4px', group: 'space', description: '最小间距刻度' },
  { name: '--wp-space-2', value: '8px', group: 'space', description: '间距刻度 2' },
  { name: '--wp-space-3', value: '12px', group: 'space', description: '间距刻度 3' },
  { name: '--wp-space-4', value: '16px', group: 'space', description: '间距刻度 4（默认内边距）' },
  { name: '--wp-space-5', value: '24px', group: 'space', description: '间距刻度 5' },
  { name: '--wp-space-6', value: '32px', group: 'space', description: '间距刻度 6' },
  { name: '--wp-radius-no', value: '0px', group: 'radius', description: '直角（贴边元素）' },
  { name: '--wp-radius-sm', value: '6px', group: 'radius', description: '小圆角：按钮、输入框' },
  { name: '--wp-radius', value: '10px', group: 'radius', description: '默认圆角：卡片、弹窗' },
  { name: '--wp-radius-lg', value: '14px', group: 'radius', description: '大圆角：抽屉、大面板' },
  {
    name: '--wp-font',
    value: "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
    group: 'font',
    description: '编辑器 UI 字体'
  },
  { name: '--wp-mono', value: "ui-monospace, SFMono-Regular, 'Cascadia Mono', Consolas, monospace", group: 'font', description: '等宽字体：类名、CSS 字段' },
  { name: '--wp-header-h', value: '56px', group: 'layout', description: '顶栏高度（影响三栏网格行高）' },
  { name: '--wp-rail-w', value: '264px', group: 'layout', description: '左栏宽度' },
  { name: '--wp-inspector-w', value: '320px', group: 'layout', description: '右栏宽度' },
  { name: '--wp-app-height', value: '100dvh', group: 'layout', description: '编辑器总高；嵌进固定容器时改这个' }
];

export type ThemeOverrides = Partial<Record<string, string>>;

const TOKEN_NAMES = new Set(TOKENS.map((token) => token.name));

/** 只接受 `--wp-*` 且登记过的令牌：拼错的变量名静默不生效，比直接报错更省事 */
export function normalizeOverrides(overrides: ThemeOverrides): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    if (!TOKEN_NAMES.has(name)) {
      console.warn(`[webpager] 未知设计令牌 ${name}，已忽略（可用 listTokens() 查看全部）`);
      continue;
    }
    entries.push([name, value]);
  }
  return entries;
}

/**
 * 把覆盖写到元素的行内样式上。
 *
 * 写到 `.wp-app` 元素而不是 `:root`：一行 CSS 就能做到「只影响这一个编辑器实例」，
 * 同页两个编辑器可以各用一套配色。
 */
export function applyTheme(target: HTMLElement, overrides: ThemeOverrides): void {
  for (const [name, value] of normalizeOverrides(overrides)) target.style.setProperty(name, value);
}

/** 清掉某几个令牌的行内覆盖（传空数组则全部清掉） */
export function resetTheme(target: HTMLElement, names?: string[]): void {
  for (const name of names ?? [...TOKEN_NAMES]) target.style.removeProperty(name);
}

/** 读当前生效值（含行内覆盖）；没设置过的返回空串 */
export function readTheme(target: HTMLElement): Record<string, string> {
  const style = getComputedStyle(target);
  const result: Record<string, string> = {};
  for (const token of TOKENS) result[token.name] = style.getPropertyValue(token.name).trim();
  return result;
}

/** 生成一份可直接丢进 CSS 的 `:root { … }` 块，方便宿主固化主题 */
export function tokensToCss(overrides: ThemeOverrides = {}, selector = ':root'): string {
  const merged = new Map(TOKENS.map((token) => [token.name, token.value]));
  for (const [name, value] of normalizeOverrides(overrides)) merged.set(name, value);
  const body = [...merged].map(([name, value]) => `  ${name}: ${value};`).join('\n');
  return `${selector} {\n${body}\n}\n`;
}

/** 按分组返回令牌，给主题编辑器做分栏 */
export function listTokens(group?: TokenMeta['group']): TokenMeta[] {
  return group ? TOKENS.filter((token) => token.group === group) : [...TOKENS];
}