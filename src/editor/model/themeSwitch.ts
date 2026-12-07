/**
 * 站点明暗切换：Tailwind class 策略。
 *
 * 机制很简单，但顺序必须严格：
 * 1. `<html>` 上挂 `.dark` 时，主题变量块（`:where(.dark)`）与 `dark:` 工具类（`:is(.dark *)`）同时生效；
 * 2. 首屏必须由 `<head>` 里的内联脚本在渲染前决定类名，否则会先闪一帧浅色；
 * 3. 切换按钮（`.wp-theme-toggle`）只改根元素的类名并记住选择，不改任何样式。
 *
 * 编辑器画布跑同一套逻辑：`applyCanvasScheme()` 给 `#wp-canvas` 挂 `.dark`，点按钮就切。
 */
import type { SiteTheme, ThemeScheme } from './theme';

export const THEME_TOGGLE_CLASS = 'wp-theme-toggle';
export const THEME_STORAGE_KEY = 'wp-theme';

/** 按钮上的太阳 / 月亮图标靠 `.dark` 互相顶掉，不需要 JS 换图 */
export const THEME_TOGGLE_CSS = `:where(.wp-page) .wp-theme-toggle {
  display: inline-flex; align-items: center; gap: .375rem;
  padding: .5rem .75rem;
  border-radius: var(--wp-btn-radius); font-weight: var(--wp-btn-weight);
  border: 1px solid var(--wp-border-color); color: var(--wp-color-text);
  background: transparent; cursor: pointer;
  transition: border-color .15s ease, color .15s ease;
}
:where(.wp-page) .wp-theme-toggle:hover { border-color: var(--wp-color-primary); color: var(--wp-color-primary); }
:where(.wp-page) .wp-theme-toggle .wp-theme-toggle-moon { display: none; }
:where(.dark) .wp-theme-toggle .wp-theme-toggle-sun { display: none; }
:where(.dark) .wp-theme-toggle .wp-theme-toggle-moon { display: inline; }`;

/** 是否需要在产物里注入切换脚本：只要页面上有按钮，或主题是“可切换”模式 */
export function themeNeedsRuntime(scheme: ThemeScheme, hasToggle: boolean): boolean {
  return hasToggle || scheme === 'switch';
}

/**
 * 首屏内联脚本：在 body 渲染前决定 `.dark`，避免白闪。
 * 只用 `try/catch` 包住 localStorage（隐私模式会抛），不引任何依赖。
 */
export function themeBootScript(theme: SiteTheme): string {
  const scheme = theme.scheme;
  return `(function(){try{var r=document.documentElement,k='${THEME_STORAGE_KEY}',s='${scheme}';
var p=null;try{p=localStorage.getItem(k)}catch(e){}
if(p!=='dark'&&p!=='light')p=null;
var q=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)');
var dark=p?p==='dark':(s==='dark'||((s==='auto'||s==='switch')&&q&&q.matches));
if(dark){r.classList.add('dark')}else if(p==='light'){r.classList.add('light')}
}catch(e){}})();`;
}

/**
 * `js/theme.js`：绑定切换按钮 + 记住选择；`auto` 模式下没有手动选择时跟随系统变化。
 */
export function themeRuntimeScript(): string {
  return `(function(){
var KEY='${THEME_STORAGE_KEY}',root=document.documentElement;
var mq=window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)'):null;
function stored(){try{var v=localStorage.getItem(KEY);return v==='dark'||v==='light'?v:null}catch(e){return null}}
function isDark(){return root.classList.contains('dark')}
function setDark(dark,persist){
  root.classList.toggle('dark',dark);
  root.classList.toggle('light',!dark&&persist);
  if(persist){try{localStorage.setItem(KEY,dark?'dark':'light')}catch(e){}}
  sync();
}
function sync(){
  var list=document.querySelectorAll('.${THEME_TOGGLE_CLASS}');
  for(var i=0;i<list.length;i++){list[i].setAttribute('aria-pressed',isDark()?'true':'false');list[i].setAttribute('title',isDark()?'切换到浅色':'切换到深色')}
}
document.addEventListener('click',function(e){
  var t=e.target;var btn=t&&t.closest?t.closest('.${THEME_TOGGLE_CLASS}'):null;
  if(!btn)return;e.preventDefault();setDark(!isDark(),true);
});
if(mq&&mq.addEventListener){mq.addEventListener('change',function(e){
  if(!stored()){root.classList.toggle('dark',e.matches)}
})}
if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',sync)}else{sync()}
})();`;
}
