/**
 * 入场动效（§5.2 AnimSpec / §6.5）。
 * - 编辑器不渲染动效：画布与几何指纹必须只看静态终态
 * - 导出：节点根元素挂 data-wp-* 属性，`js/motion.js` 给 <html> 加 `wp-motion` 后才接手
 * - 脚本缺失或被 CSP 拦下时没有 `wp-motion`，初值不生效，页面照常可见
 */
import type { AnimSpec } from '../model/types';

export const MOTION_PRESETS: { value: AnimSpec['preset']; label: string }[] = [
  { value: 'fade-up', label: '上浮淡入' },
  { value: 'fade-in', label: '淡入' },
  { value: 'scale-in', label: '轻微放大' },
  { value: 'slide-left', label: '从右滑入' },
  { value: 'slide-right', label: '从左滑入' }
];

export const MOTION_TRIGGERS: { value: AnimSpec['trigger']; label: string }[] = [
  { value: 'load', label: '载入' },
  { value: 'scroll', label: '滚动进入' },
  { value: 'hover', label: '悬停' }
];

export const MOTION_EASINGS: { value: AnimSpec['easing']; label: string }[] = [
  { value: 'ease-out', label: 'ease-out' },
  { value: 'ease-in-out', label: 'ease-in-out' },
  { value: 'linear', label: 'linear' }
];

export function defaultAnim(): AnimSpec {
  return { preset: 'fade-up', trigger: 'scroll', delayMs: 0, durationMs: 600, easing: 'ease-out', once: true };
}

export function animAttrs(spec: AnimSpec): string {
  const once = spec.trigger !== 'load' && spec.once ? ' data-wp-once' : '';
  return (
    ` data-wp-anim="${spec.preset}" data-wp-trigger="${spec.trigger}"` +
    ` data-wp-delay="${spec.delayMs}" data-wp-duration="${spec.durationMs}"` +
    ` data-wp-easing="${spec.easing}"${once}`
  );
}

/** 把动效属性插进片段模板的第一个起始标签 */
export function withAnim(html: string, spec: AnimSpec): string {
  return html.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1${animAttrs(spec)}`);
}

/** head 里同步挂 motion.js：类名要在首帧前加上，避免"先显示再隐藏"的闪动 */
export function withMotionScript(html: string): string {
  return html.includes('js/motion.js') ? html : html.replace('</head>', '<script src="js/motion.js"></script></head>');
}

/** 导出进 base.css 的初值与过渡；只在 html.wp-motion 下生效 */
export const MOTION_CSS = `html.wp-motion [data-wp-anim]{opacity:0;will-change:opacity,transform;transition:opacity 600ms ease-out,transform 600ms ease-out}
html.wp-motion [data-wp-anim="fade-up"]:not(.wp-in){transform:translateY(24px)}
html.wp-motion [data-wp-anim="scale-in"]:not(.wp-in){transform:scale(0.96)}
html.wp-motion [data-wp-anim="slide-left"]:not(.wp-in){transform:translateX(32px)}
html.wp-motion [data-wp-anim="slide-right"]:not(.wp-in){transform:translateX(-32px)}
html.wp-motion [data-wp-anim].wp-in{opacity:1;transform:none}
@media (prefers-reduced-motion: reduce){html.wp-motion [data-wp-anim]{opacity:1;transform:none;transition:none}}
`;

/** 导出产物 js/motion.js（≤3KB，无依赖） */
export const MOTION_JS = `(function(){
  var d=document,h=d.documentElement;
  if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  h.classList.add('wp-motion');
  function show(el){
    el.style.transitionDelay=(el.getAttribute('data-wp-delay')||'0')+'ms';
    el.style.transitionDuration=(el.getAttribute('data-wp-duration')||'600')+'ms';
    el.style.transitionTimingFunction=el.getAttribute('data-wp-easing')||'ease-out';
    el.classList.add('wp-in');
  }
  function hide(el){el.classList.remove('wp-in');}
  function once(el){return el.getAttribute('data-wp-once')!==null;}
  function start(){
    var items=[].slice.call(d.querySelectorAll('[data-wp-anim]'));
    var load=[],scroll=[],hover=[];
    items.forEach(function(el){
      var t=el.getAttribute('data-wp-trigger')||'load';
      (t==='scroll'?scroll:t==='hover'?hover:load).push(el);
    });
    if(load.length)requestAnimationFrame(function(){requestAnimationFrame(function(){load.forEach(show);});});
    if(scroll.length){
      if('IntersectionObserver' in window){
        var io=new IntersectionObserver(function(entries){
          entries.forEach(function(e){
            if(e.isIntersecting){show(e.target);if(once(e.target))io.unobserve(e.target);}
            else if(!once(e.target))hide(e.target);
          });
        },{threshold:0.15});
        scroll.forEach(function(el){io.observe(el);});
      }else scroll.forEach(show);
    }
    hover.forEach(function(el){
      el.addEventListener('mouseenter',function(){show(el);});
      el.addEventListener('mouseleave',function(){if(!once(el))hide(el);});
    });
  }
  if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',start);else start();
})();
`;
