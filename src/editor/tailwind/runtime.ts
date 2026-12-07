/**
 * 画布内 Tailwind 运行时（§4 / §6.2）。
 *
 * 项目不引入 Tailwind 编译链：画布与导出都要离线、结果确定，而且类名是运行期
 * 由用户粘贴/编辑出来的，构建期扫描不到。所以这里是一个按需编译的模拟器——
 * 只覆盖常用工具类，但按 Tailwind v3 的真实取值表实现，避免“粘贴过来的类名不生效”。
 *
 * 生成的规则写进 `<style data-tw>`，导出时原样快照成 css/utilities.css。
 */
import { colorHex } from './paletteHex';
import { parseUtilityClass, type UtilityToken } from './parseUtilityClass';

/* ---------------------------------------------------------------- 取值表 */

/** 间距刻度（Tailwind 默认 0.25rem 基准，这里换成 px 便于读数） */
const SPACE: Record<string, string> = {
  '0': '0px',
  '0.5': '2px',
  '1': '4px',
  '1.5': '6px',
  '2': '8px',
  '2.5': '10px',
  '3': '12px',
  '3.5': '14px',
  '4': '16px',
  '5': '20px',
  '6': '24px',
  '7': '28px',
  '8': '32px',
  '9': '36px',
  '10': '40px',
  '11': '44px',
  '12': '48px',
  '13': '52px',
  '14': '56px',
  '15': '60px',
  '16': '64px',
  '17': '68px',
  '18': '72px',
  '19': '76px',
  '20': '80px',
  '21': '84px',
  '22': '88px',
  '23': '92px',
  '24': '96px',
  '25': '100px',
  '28': '112px',
  '30': '120px',
  '32': '128px',
  '35': '140px',
  '36': '144px',
  '40': '160px',
  '44': '176px',
  '45': '180px',
  '48': '192px',
  '50': '200px',
  '52': '208px',
  '55': '220px',
  '56': '224px',
  '60': '240px',
  '64': '256px',
  '65': '260px',
  '70': '280px',
  '72': '288px',
  '75': '300px',
  '80': '320px',
  '85': '340px',
  '90': '360px',
  '95': '380px',
  '96': '384px',
  px: '1px',
  auto: 'auto'
};

/** 宽高专用比例 */
const FRACTION: Record<string, string> = {
  '1/2': '50%',
  '1/3': '33.333333%',
  '2/3': '66.666667%',
  '1/4': '25%',
  '2/4': '50%',
  '3/4': '75%',
  '1/5': '20%',
  '2/5': '40%',
  '3/5': '60%',
  '4/5': '80%',
  '1/6': '16.666667%',
  '2/6': '33.333333%',
  '3/6': '50%',
  '4/6': '66.666667%',
  '5/6': '83.333333%',
  '1/12': '8.333333%',
  '2/12': '16.666667%',
  '3/12': '25%',
  '4/12': '33.333333%',
  '5/12': '41.666667%',
  '6/12': '50%',
  '7/12': '58.333333%',
  '8/12': '66.666667%',
  '9/12': '75%',
  '10/12': '83.333333%',
  '11/12': '91.666667%',
  full: '100%'
};

const RADIUS: Record<string, string> = {
  none: '0px',
  sm: '2px',
  DEFAULT: '4px',
  '': '4px',
  md: '6px',
  lg: '8px',
  xl: '12px',
  '2xl': '16px',
  '3xl': '24px',
  full: '9999px'
};

const FONT_SIZE: Record<string, [string, string]> = {
  xs: ['12px', '16px'],
  sm: ['14px', '20px'],
  base: ['16px', '24px'],
  lg: ['18px', '28px'],
  xl: ['20px', '28px'],
  '2xl': ['24px', '32px'],
  '3xl': ['30px', '36px'],
  '4xl': ['36px', '40px'],
  '5xl': ['48px', '1'],
  '6xl': ['60px', '1'],
  '7xl': ['72px', '1'],
  '8xl': ['96px', '1'],
  '9xl': ['128px', '1']
};

const FONT_WEIGHT: Record<string, string> = {
  thin: '100',
  extralight: '200',
  light: '300',
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900'
};

const FONT_FAMILY: Record<string, string> = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'
};

const LEADING: Record<string, string> = {
  none: '1',
  tight: '1.25',
  snug: '1.375',
  normal: '1.5',
  relaxed: '1.625',
  loose: '2',
  3: '12px',
  4: '16px',
  5: '20px',
  6: '24px',
  7: '28px',
  8: '32px',
  9: '36px',
  10: '40px'
};

const TRACKING: Record<string, string> = {
  tighter: '-0.05em',
  tight: '-0.025em',
  normal: '0em',
  wide: '0.025em',
  wider: '0.05em',
  widest: '0.1em'
};

const SHADOW: Record<string, string> = {
  sm: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
  DEFAULT: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  '': '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
  '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)',
  inner: 'inset 0 2px 4px 0 rgb(0 0 0 / 0.05)',
  none: 'none'
};

const SIDES: Record<string, string[]> = {
  p: ['padding'],
  px: ['padding-left', 'padding-right'],
  py: ['padding-top', 'padding-bottom'],
  ps: ['padding-inline-start'],
  pe: ['padding-inline-end'],
  pt: ['padding-top'],
  pr: ['padding-right'],
  pb: ['padding-bottom'],
  pl: ['padding-left'],
  m: ['margin'],
  mx: ['margin-left', 'margin-right'],
  my: ['margin-top', 'margin-bottom'],
  ms: ['margin-inline-start'],
  me: ['margin-inline-end'],
  mt: ['margin-top'],
  mr: ['margin-right'],
  mb: ['margin-bottom'],
  ml: ['margin-left'],
  inset: ['top', 'right', 'bottom', 'left'],
  'inset-x': ['left', 'right'],
  'inset-y': ['top', 'bottom'],
  top: ['top'],
  right: ['right'],
  bottom: ['bottom'],
  left: ['left'],
  'border-x': ['border-left-width', 'border-right-width'],
  'border-y': ['border-top-width', 'border-bottom-width'],
  'border-t': ['border-top-width'],
  'border-r': ['border-right-width'],
  'border-b': ['border-bottom-width'],
  'border-l': ['border-left-width'],
  'border-s': ['border-inline-start-width'],
  'border-e': ['border-inline-end-width'],
  gap: ['gap'],
  'gap-x': ['column-gap'],
  'gap-y': ['row-gap']
};

/** 取值固定或语义化的整类规则：key 是去掉 variants 后的完整类名 */
const EXACT: Record<string, string> = {
  /* display */
  block: 'display: block;',
  'inline-block': 'display: inline-block;',
  inline: 'display: inline;',
  flex: 'display: flex;',
  'inline-flex': 'display: inline-flex;',
  grid: 'display: grid;',
  'inline-grid': 'display: inline-grid;',
  table: 'display: table;',
  'table-row': 'display: table-row;',
  'table-cell': 'display: table-cell;',
  contents: 'display: contents;',
  'flow-root': 'display: flow-root;',
  'list-item': 'display: list-item;',
  hidden: 'display: none;',
  /* position */
  static: 'position: static;',
  fixed: 'position: fixed;',
  absolute: 'position: absolute;',
  relative: 'position: relative;',
  sticky: 'position: sticky;',
  /* visibility / stacking */
  visible: 'visibility: visible;',
  invisible: 'visibility: hidden;',
  'z-auto': 'z-index: auto;',
  'z-0': 'z-index: 0;',
  'z-10': 'z-index: 10;',
  'z-20': 'z-index: 20;',
  'z-30': 'z-index: 30;',
  'z-40': 'z-index: 40;',
  'z-50': 'z-index: 50;',
  /* box / overflow */
  'box-border': 'box-sizing: border-box;',
  'box-content': 'box-sizing: content-box;',
  'overflow-hidden': 'overflow: hidden;',
  'overflow-auto': 'overflow: auto;',
  'overflow-visible': 'overflow: visible;',
  'overflow-scroll': 'overflow: scroll;',
  'overflow-clip': 'overflow: clip;',
  'overflow-x-auto': 'overflow-x: auto;',
  'overflow-x-hidden': 'overflow-x: hidden;',
  'overflow-y-auto': 'overflow-y: auto;',
  'overflow-y-hidden': 'overflow-y: hidden;',
  'float-left': 'float: left;',
  'float-right': 'float: right;',
  'float-none': 'float: none;',
  'clear-left': 'clear: left;',
  'clear-right': 'clear: right;',
  'clear-both': 'clear: both;',
  'clear-none': 'clear: none;',
  /* flex / grid */
  'flex-row': 'flex-direction: row;',
  'flex-row-reverse': 'flex-direction: row-reverse;',
  'flex-col': 'flex-direction: column;',
  'flex-col-reverse': 'flex-direction: column-reverse;',
  'flex-wrap': 'flex-wrap: wrap;',
  'flex-wrap-reverse': 'flex-wrap: wrap-reverse;',
  'flex-nowrap': 'flex-wrap: nowrap;',
  'flex-1': 'flex: 1 1 0%;',
  'flex-auto': 'flex: 1 1 auto;',
  'flex-initial': 'flex: 0 1 auto;',
  'flex-none': 'flex: none;',
  'flex-grow': 'flex-grow: 1;',
  'flex-grow-0': 'flex-grow: 0;',
  'flex-shrink': 'flex-shrink: 1;',
  'flex-shrink-0': 'flex-shrink: 0;',
  'basis-auto': 'flex-basis: auto;',
  'basis-full': 'flex-basis: 100%;',
  'grid-flow-row': 'grid-auto-flow: row;',
  'grid-flow-col': 'grid-auto-flow: column;',
  'grid-flow-dense': 'grid-auto-flow: dense;',
  /* align / justify */
  'items-start': 'align-items: flex-start;',
  'items-center': 'align-items: center;',
  'items-end': 'align-items: flex-end;',
  'items-stretch': 'align-items: stretch;',
  'items-baseline': 'align-items: baseline;',
  'justify-start': 'justify-content: flex-start;',
  'justify-center': 'justify-content: center;',
  'justify-end': 'justify-content: flex-end;',
  'justify-between': 'justify-content: space-between;',
  'justify-around': 'justify-content: space-around;',
  'justify-evenly': 'justify-content: space-evenly;',
  'justify-items-start': 'justify-items: start;',
  'justify-items-center': 'justify-items: center;',
  'justify-items-end': 'justify-items: end;',
  'justify-items-stretch': 'justify-items: stretch;',
  'justify-self-auto': 'justify-self: auto;',
  'justify-self-start': 'justify-self: start;',
  'justify-self-center': 'justify-self: center;',
  'justify-self-end': 'justify-self: end;',
  'justify-self-stretch': 'justify-self: stretch;',
  'content-center': 'align-content: center;',
  'content-start': 'align-content: flex-start;',
  'content-end': 'align-content: flex-end;',
  'content-between': 'align-content: space-between;',
  'content-around': 'align-content: space-around;',
  'content-evenly': 'align-content: space-evenly;',
  'self-auto': 'align-self: auto;',
  'self-start': 'align-self: flex-start;',
  'self-center': 'align-self: center;',
  'self-end': 'align-self: flex-end;',
  'self-stretch': 'align-self: stretch;',
  'place-items-center': 'place-items: center;',
  'place-items-start': 'place-items: start;',
  'place-items-end': 'place-items: end;',
  'place-items-stretch': 'place-items: stretch;',
  'place-content-center': 'place-content: center;',
  'place-content-between': 'place-content: space-between;',
  'place-self-center': 'place-self: center;',
  'place-self-start': 'place-self: start;',
  'place-self-end': 'place-self: end;',
  /* spacing helpers */
  'mx-auto': 'margin-left: auto; margin-right: auto;',
  'my-auto': 'margin-top: auto; margin-bottom: auto;',
  'm-auto': 'margin: auto;',
  'ml-auto': 'margin-left: auto;',
  'mr-auto': 'margin-right: auto;',
  'mt-auto': 'margin-top: auto;',
  'mb-auto': 'margin-bottom: auto;',
  /* typography */
  'text-left': 'text-align: left;',
  'text-center': 'text-align: center;',
  'text-right': 'text-align: right;',
  'text-justify': 'text-align: justify;',
  'text-start': 'text-align: start;',
  'text-end': 'text-align: end;',
  'font-thin': 'font-weight: 100;',
  'font-extralight': 'font-weight: 200;',
  'font-light': 'font-weight: 300;',
  'font-normal': 'font-weight: 400;',
  'font-medium': 'font-weight: 500;',
  'font-semibold': 'font-weight: 600;',
  'font-bold': 'font-weight: 700;',
  'font-extrabold': 'font-weight: 800;',
  'font-black': 'font-weight: 900;',
  italic: 'font-style: italic;',
  'not-italic': 'font-style: normal;',
  'underline': 'text-decoration-line: underline;',
  'overline': 'text-decoration-line: overline;',
  'line-through': 'text-decoration-line: line-through;',
  'no-underline': 'text-decoration-line: none;',
  'text-uppercase': 'text-transform: uppercase;',
  uppercase: 'text-transform: uppercase;',
  lowercase: 'text-transform: lowercase;',
  capitalize: 'text-transform: capitalize;',
  'normal-case': 'text-transform: none;',
  'whitespace-normal': 'white-space: normal;',
  'whitespace-nowrap': 'white-space: nowrap;',
  'whitespace-pre': 'white-space: pre;',
  'whitespace-pre-wrap': 'white-space: pre-wrap;',
  'break-normal': 'overflow-wrap: normal; word-break: normal;',
  'break-words': 'overflow-wrap: break-word;',
  'break-all': 'word-break: break-all;',
  'break-keep': 'word-break: keep-all;',
  'text-ellipsis': 'text-overflow: ellipsis;',
  'text-clip': 'text-overflow: clip;',
  truncate: 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap;',
  /* list */
  'list-none': 'list-style-type: none;',
  'list-disc': 'list-style-type: disc;',
  'list-decimal': 'list-style-type: decimal;',
  'list-inside': 'list-style-position: inside;',
  'list-outside': 'list-style-position: outside;',
  /* misc */
  'cursor-pointer': 'cursor: pointer;',
  'cursor-default': 'cursor: default;',
  'cursor-auto': 'cursor: auto;',
  'cursor-move': 'cursor: move;',
  'cursor-not-allowed': 'cursor: not-allowed;',
  'cursor-text': 'cursor: text;',
  'select-none': 'user-select: none;',
  'select-text': 'user-select: text;',
  'select-all': 'user-select: all;',
  'select-auto': 'user-select: auto;',
  'pointer-events-none': 'pointer-events: none;',
  'pointer-events-auto': 'pointer-events: auto;',
  'resize-none': 'resize: none;',
  'resize-y': 'resize: vertical;',
  'resize-x': 'resize: horizontal;',
  'appearance-none': 'appearance: none;',
  'object-cover': 'object-fit: cover;',
  'object-contain': 'object-fit: contain;',
  'object-fill': 'object-fit: fill;',
  'object-none': 'object-fit: none;',
  'object-scale-down': 'object-fit: scale-down;',
  'object-center': 'object-position: center;',
  'object-top': 'object-position: top;',
  'object-bottom': 'object-position: bottom;',
  'object-left': 'object-position: left;',
  'object-right': 'object-position: right;',
  /* backgrounds */
  'bg-cover': 'background-size: cover;',
  'bg-contain': 'background-size: contain;',
  'bg-auto': 'background-size: auto;',
  'bg-center': 'background-position: center;',
  'bg-top': 'background-position: top;',
  'bg-bottom': 'background-position: bottom;',
  'bg-left': 'background-position: left;',
  'bg-right': 'background-position: right;',
  'bg-no-repeat': 'background-repeat: no-repeat;',
  'bg-repeat': 'background-repeat: repeat;',
  'bg-repeat-x': 'background-repeat: repeat-x;',
  'bg-repeat-y': 'background-repeat: repeat-y;',
  'bg-none': 'background-image: none;',
  'bg-fixed': 'background-attachment: fixed;',
  'bg-local': 'background-attachment: local;',
  'bg-scroll': 'background-attachment: scroll;',
  'aspect-auto': 'aspect-ratio: auto;',
  'aspect-square': 'aspect-ratio: 1 / 1;',
  'aspect-video': 'aspect-ratio: 16 / 9;',
  /* borders */
  border: 'border-width: 1px;',
  'border-0': 'border-width: 0px;',
  'border-2': 'border-width: 2px;',
  'border-4': 'border-width: 4px;',
  'border-8': 'border-width: 8px;',
  'border-solid': 'border-style: solid;',
  'border-dashed': 'border-style: dashed;',
  'border-dotted': 'border-style: dotted;',
  'border-double': 'border-style: double;',
  'border-none': 'border-style: none;',
  'border-hidden': 'border-style: hidden;',
  /* shadows / effects */
  shadow: `box-shadow: ${SHADOW.DEFAULT};`,
  'shadow-sm': `box-shadow: ${SHADOW.sm};`,
  'shadow-md': `box-shadow: ${SHADOW.md};`,
  'shadow-lg': `box-shadow: ${SHADOW.lg};`,
  'shadow-xl': `box-shadow: ${SHADOW.xl};`,
  'shadow-2xl': `box-shadow: ${SHADOW['2xl']};`,
  'shadow-inner': `box-shadow: ${SHADOW.inner};`,
  'shadow-none': `box-shadow: ${SHADOW.none};`,
  'opacity-0': 'opacity: 0;',
  'opacity-5': 'opacity: 0.05;',
  'opacity-10': 'opacity: 0.1;',
  'opacity-20': 'opacity: 0.2;',
  'opacity-25': 'opacity: 0.25;',
  'opacity-30': 'opacity: 0.3;',
  'opacity-40': 'opacity: 0.4;',
  'opacity-50': 'opacity: 0.5;',
  'opacity-60': 'opacity: 0.6;',
  'opacity-70': 'opacity: 0.7;',
  'opacity-75': 'opacity: 0.75;',
  'opacity-80': 'opacity: 0.8;',
  'opacity-90': 'opacity: 0.9;',
  'opacity-95': 'opacity: 0.95;',
  'opacity-100': 'opacity: 1;',
  /* transitions */
  transition:
    'transition-property: color, background-color, border-color, text-decoration-color, fill, stroke, opacity, box-shadow, transform, filter, backdrop-filter; transition-duration: 150ms; transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'transition-none': 'transition-property: none;',
  'transition-all': 'transition-property: all; transition-duration: 150ms; transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'transition-colors':
    'transition-property: color, background-color, border-color, text-decoration-color, fill, stroke; transition-duration: 150ms; transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'transition-opacity': 'transition-property: opacity; transition-duration: 150ms; transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'transition-transform': 'transition-property: transform; transition-duration: 150ms; transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'transition-shadow': 'transition-property: box-shadow; transition-duration: 150ms;',
  'ease-linear': 'transition-timing-function: linear;',
  'ease-in': 'transition-timing-function: cubic-bezier(0.4, 0, 1, 1);',
  'ease-out': 'transition-timing-function: cubic-bezier(0, 0, 0.2, 1);',
  'ease-in-out': 'transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);',
  'delay-0': 'transition-delay: 0ms;',
  'delay-100': 'transition-delay: 100ms;',
  'delay-200': 'transition-delay: 200ms;',
  'delay-300': 'transition-delay: 300ms;',
  /* transform */
  transform: 'transform: translate(var(--wp-tx, 0), var(--wp-ty, 0)) rotate(var(--wp-rotate, 0)) scale(var(--wp-scale, 1));',
  'transform-none': 'transform: none;',
  'origin-center': 'transform-origin: center;',
  'origin-top': 'transform-origin: top;',
  'origin-bottom': 'transform-origin: bottom;',
  'origin-left': 'transform-origin: left;',
  'origin-right': 'transform-origin: right;',
  /* a11y */
  'sr-only':
    'position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border-width: 0;',
  'not-sr-only': 'position: static; width: auto; height: auto; padding: 0; margin: 0; overflow: visible; clip: auto; white-space: normal;',
  /* 尺寸关键字 */
  'w-full': 'width: 100%;',
  'w-auto': 'width: auto;',
  'w-screen': 'width: 100vw;',
  'w-min': 'width: min-content;',
  'w-max': 'width: max-content;',
  'w-fit': 'width: fit-content;',
  'h-full': 'height: 100%;',
  'h-auto': 'height: auto;',
  'h-screen': 'height: 100vh;',
  'h-min': 'height: min-content;',
  'h-max': 'height: max-content;',
  'h-fit': 'height: fit-content;',
  'min-h-screen': 'min-height: 100vh;',
  'min-h-full': 'min-height: 100%;',
  'min-h-0': 'min-height: 0px;',
  'max-h-full': 'max-height: 100%;',
  'max-h-screen': 'max-height: 100vh;',
  'min-w-0': 'min-width: 0px;',
  'min-w-full': 'min-width: 100%;',
  'max-w-none': 'max-width: none;',
  'max-w-full': 'max-width: 100%;',
  'max-w-min': 'max-width: min-content;',
  'max-w-max': 'max-width: max-content;',
  'max-w-fit': 'max-width: fit-content;',
  'max-w-prose': 'max-width: 65ch;',
  'max-w-screen-sm': 'max-width: 640px;',
  'max-w-screen-md': 'max-width: 768px;',
  'max-w-screen-lg': 'max-width: 1024px;',
  'max-w-screen-xl': 'max-width: 1280px;',
  'max-w-screen-2xl': 'max-width: 1536px;',
  'max-w-xs': 'max-width: 20rem;',
  'max-w-sm': 'max-width: 24rem;',
  'max-w-md': 'max-width: 28rem;',
  'max-w-lg': 'max-width: 32rem;',
  'max-w-xl': 'max-width: 36rem;',
  'max-w-2xl': 'max-width: 42rem;',
  'max-w-3xl': 'max-width: 48rem;',
  'max-w-4xl': 'max-width: 56rem;',
  'max-w-5xl': 'max-width: 64rem;',
  'max-w-6xl': 'max-width: 72rem;',
  'max-w-7xl': 'max-width: 80rem;',
  'leading-none': `line-height: ${LEADING.none};`,
  'leading-tight': `line-height: ${LEADING.tight};`,
  'leading-snug': `line-height: ${LEADING.snug};`,
  'leading-normal': `line-height: ${LEADING.normal};`,
  'leading-relaxed': `line-height: ${LEADING.relaxed};`,
  'leading-loose': `line-height: ${LEADING.loose};`,
  'tracking-tighter': `letter-spacing: ${TRACKING.tighter};`,
  'tracking-tight': `letter-spacing: ${TRACKING.tight};`,
  'tracking-normal': `letter-spacing: ${TRACKING.normal};`,
  'tracking-wide': `letter-spacing: ${TRACKING.wide};`,
  'tracking-wider': `letter-spacing: ${TRACKING.wider};`,
  'tracking-widest': `letter-spacing: ${TRACKING.widest};`,
  /* 颜色快捷 */
  'text-white': 'color: #ffffff;',
  'text-black': 'color: #000000;',
  'bg-white': 'background-color: #ffffff;',
  'bg-black': 'background-color: #000000;',
  'bg-transparent': 'background-color: transparent;',
  'border-white': 'border-color: #ffffff;',
  'border-black': 'border-color: #000000;',
  'divide-white': 'border-color: #ffffff;',
  'divide-black': 'border-color: #000000;'
};

/** 尺寸类：utility → 属性名（同一族共用一条取值解析） */
const SIZE_PROPS: Record<string, string> = {
  w: 'width',
  h: 'height',
  'min-w': 'min-width',
  'min-h': 'min-height',
  'max-w': 'max-width',
  'max-h': 'max-height',
  'basis': 'flex-basis',
  'size': 'width'
};

const SPACE_PROPS = new Set(['p', 'px', 'py', 'ps', 'pe', 'pt', 'pr', 'pb', 'pl', 'm', 'mx', 'my', 'ms', 'me', 'mt', 'mr', 'mb', 'ml']);

const RESPONSIVE: Record<string, string> = {
  sm: '(min-width: 640px)',
  md: '(min-width: 768px)',
  lg: '(min-width: 1024px)',
  xl: '(min-width: 1280px)',
  '2xl': '(min-width: 1536px)',
  'max-sm': '(max-width: 639px)',
  'max-md': '(max-width: 767px)',
  'max-lg': '(max-width: 1023px)',
  'max-xl': '(max-width: 1279px)',
  'max-2xl': '(max-width: 1535px)',
  'motion-safe': '(prefers-reduced-motion: no-preference)',
  'motion-reduce': '(prefers-reduced-motion: reduce)',
  print: 'print'
};

const STATE_VARIANTS: Record<string, string> = {
  hover: ':hover',
  focus: ':focus',
  'focus-visible': ':focus-visible',
  'focus-within': ':focus-within',
  active: ':active',
  visited: ':visited',
  disabled: ':disabled',
  checked: ':checked',
  required: ':required',
  invalid: ':invalid',
  target: ':target'
};

const PSEUDO_CHILD: Record<string, string> = {
  first: ':first-child',
  last: ':last-child',
  only: ':only-child',
  odd: ':nth-child(odd)',
  even: ':nth-child(even)',
  'first-of-type': ':first-of-type',
  'last-of-type': ':last-of-type'
};

const GROUP_VARIANTS: Record<string, string> = {
  'group-hover': '.group:hover',
  'group-focus': '.group:focus',
  'group-active': '.group:active',
  'peer-hover': '.peer:hover',
  'peer-focus': '.peer:focus',
  'peer-checked': '.peer:checked'
};

/**
 * `dark:` 走 Tailwind 的 class 策略（`darkMode: 'class'`），不是 `prefers-color-scheme`。
 * 这样站点的明暗切换按钮只改根元素上的 `.dark`，工具类与主题变量一起翻，
 * 不必为“跟随系统 / 手动切换”维护两套 CSS。
 */
const DARK_VARIANT = ':is(.dark *)';

const GRADIENT_DIR: Record<string, string> = {
  r: 'to right',
  l: 'to left',
  t: 'to top',
  b: 'to bottom',
  tr: 'to top right',
  tl: 'to top left',
  br: 'to bottom right',
  bl: 'to bottom left'
};

const GRADIENT_IMAGE =
  'linear-gradient(var(--wp-grad-dir, to right), var(--wp-grad-from, transparent), var(--wp-grad-via, var(--wp-grad-from, transparent)), var(--wp-grad-to, transparent))';

/* ---------------------------------------------------------------- 工具函数 */

/** 间距 / 比例 / 关键字 → CSS 长度；识别不了返回 null（不产无效声明） */
function lengthOf(value: string, arbitrary: boolean, allowFraction = true): string | null {
  if (arbitrary) {
    if (value === '') return null;
    // 纯数字的任意值补 px（`p-[13]` 是常见手误）
    return /^-?\d+(\.\d+)?$/.test(value) ? `${value}px` : value;
  }
  if (allowFraction && FRACTION[value]) return FRACTION[value];
  const space = SPACE[value];
  if (space) return space;
  return null;
}

function negative(decls: string, isNegative: boolean | undefined): string {
  if (!isNegative) return decls;
  return decls.replace(/(-?\d*\.?\d+)(px|%|rem|em|vh|vw|ch)?/g, (match, num: string, unit: string | undefined) => {
    if (num === '0') return match;
    return `-${num}${unit ?? ''}`;
  });
}

function restOf(token: UtilityToken): string {
  if (token.arbitrary) return `${token.utility}-[${token.value}]`;
  return token.value ? `${token.utility}-${token.value}` : token.utility;
}

function joinSides(props: string[], value: string): string {
  return props.map((prop) => `${prop}: ${value};`).join(' ');
}

/* ---------------------------------------------------------------- 解析 */

interface Resolved {
  decls: string;
  /** 选择器后缀（space-y 这类要打到子元素上） */
  suffix?: string;
}

function resolveToken(token: UtilityToken): Resolved | null {
  const rest = restOf(token);
  const value = token.value;

  if (!token.arbitrary) {
    const exact = EXACT[rest];
    if (exact) return { decls: exact };
  }

  const sides = SIDES[token.utility];

  /* 内边距 / 外边距 / inset / gap */
  if (sides && SPACE_PROPS.has(token.utility)) {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: negative(joinSides(sides, len), token.negative) };
  }
  if (sides && token.utility === 'inset') {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: negative(joinSides(sides, len), token.negative) };
  }
  if (sides && /^inset-(x|y)$|^(top|right|bottom|left)$/.test(token.utility)) {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: negative(joinSides(sides, len), token.negative) };
  }
  if (token.utility === 'gap' || token.utility === 'gap-x' || token.utility === 'gap-y') {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    return { decls: joinSides(sides ?? ['gap'], len) };
  }

  /* 尺寸 */
  const sizeProp = SIZE_PROPS[token.utility];
  if (sizeProp && !token.arbitrary) {
    const len = lengthOf(value, false);
    if (!len) return null;
    if (token.utility === 'size') {
      return { decls: `width: ${len}; height: ${len};` };
    }
    return { decls: `${sizeProp}: ${len};` };
  }
  if (sizeProp && token.arbitrary) {
    const len = lengthOf(value, true, false);
    if (!len) return null;
    if (token.utility === 'size') return { decls: `width: ${len}; height: ${len};` };
    return { decls: `${sizeProp}: ${len};` };
  }

  /* 圆角 */
  if (token.utility.startsWith('rounded')) {
    const radius = token.arbitrary ? value : RADIUS[value] ?? null;
    if (radius === null) return null;
    const map: Record<string, string[]> = {
      rounded: ['border-radius'],
      'rounded-t': ['border-top-left-radius', 'border-top-right-radius'],
      'rounded-b': ['border-bottom-left-radius', 'border-bottom-right-radius'],
      'rounded-l': ['border-top-left-radius', 'border-bottom-left-radius'],
      'rounded-r': ['border-top-right-radius', 'border-bottom-right-radius'],
      'rounded-s': ['border-start-start-radius', 'border-end-start-radius'],
      'rounded-e': ['border-start-end-radius', 'border-end-end-radius'],
      'rounded-tl': ['border-top-left-radius'],
      'rounded-tr': ['border-top-right-radius'],
      'rounded-br': ['border-bottom-right-radius'],
      'rounded-bl': ['border-bottom-left-radius']
    };
    const props = map[token.utility];
    if (!props) return null;
    return { decls: joinSides(props, radius) };
  }

  /* 边框宽度 / 颜色 / 样式 */
  if (token.utility === 'border' || /^border-(x|y|t|r|b|l|s|e)$/.test(token.utility)) {
    const hex = colorHex(value);
    if (hex) {
      const props = token.utility === 'border'
        ? ['border-color']
        : (SIDES[token.utility] ?? []).map((prop) => prop.replace('-width', '-color'));
      return props.length ? { decls: joinSides(props, hex) } : null;
    }
    const width = value === '' ? '1px' : /^\d+$/.test(value) ? `${value}px` : null;
    if (width) {
      const props = token.utility === 'border' ? ['border-width'] : SIDES[token.utility] ?? [];
      return props.length ? { decls: joinSides(props, width) } : null;
    }
    return null;
  }

  /* 文本：字号 / 颜色 / 任意值 */
  if (token.utility === 'text') {
    if (token.arbitrary) {
      const hex = colorHex(value);
      if (hex) return { decls: `color: ${hex};` };
      return { decls: `font-size: ${value};` };
    }
    const size = FONT_SIZE[value];
    if (size) return { decls: `font-size: ${size[0]}; line-height: ${size[1]};` };
    const hex = colorHex(value);
    if (hex) return { decls: `color: ${hex};` };
    return null;
  }

  /* 字体族 / 字重 */
  if (token.utility === 'font') {
    const family = FONT_FAMILY[value];
    if (family) return { decls: `font-family: ${family};` };
    const weight = FONT_WEIGHT[value];
    if (weight) return { decls: `font-weight: ${weight};` };
    return null;
  }

  /* 行高 / 字距 */
  if (token.utility === 'leading') {
    if (token.arbitrary) return { decls: `line-height: ${value};` };
    const leading = LEADING[value];
    if (leading) return { decls: `line-height: ${leading};` };
    const space = SPACE[value];
    return space ? { decls: `line-height: ${space};` } : null;
  }
  if (token.utility === 'tracking') {
    if (token.arbitrary) return { decls: `letter-spacing: ${value};` };
    const tracking = TRACKING[value];
    return tracking ? { decls: `letter-spacing: ${tracking};` } : null;
  }

  /* 背景：颜色 / 渐变 / 图片 */
  if (token.utility === 'bg') {
    const hex = colorHex(value);
    if (hex) return { decls: `background-color: ${hex};` };
    if (token.arbitrary) return { decls: `background-color: ${value};` };
    return null;
  }
  if (token.utility === 'bg-gradient-to') {
    const dir = GRADIENT_DIR[value];
    if (!dir) return null;
    return { decls: `--wp-grad-dir: ${dir}; background-image: ${GRADIENT_IMAGE};` };
  }
  if (token.utility === 'from' || token.utility === 'via' || token.utility === 'to') {
    const hex = colorHex(value);
    if (!hex) return null;
    const prop = token.utility === 'from' ? '--wp-grad-from' : token.utility === 'via' ? '--wp-grad-via' : '--wp-grad-to';
    return { decls: `${prop}: ${hex};` };
  }

  /* 栅格 */
  if (token.utility === 'grid-cols') {
    const cols = /^\d+$/.test(value) ? `repeat(${value}, minmax(0, 1fr))` : value;
    return { decls: `grid-template-columns: ${cols};` };
  }
  if (token.utility === 'grid-rows') {
    const rows = /^\d+$/.test(value) ? `repeat(${value}, minmax(0, 1fr))` : value;
    return { decls: `grid-template-rows: ${rows};` };
  }
  if (token.utility === 'col-span') {
    if (value === 'full') return { decls: 'grid-column: 1 / -1;' };
    return /^\d+$/.test(value) ? { decls: `grid-column: span ${value} / span ${value};` } : null;
  }
  if (token.utility === 'row-span') {
    if (value === 'full') return { decls: 'grid-row: 1 / -1;' };
    return /^\d+$/.test(value) ? { decls: `grid-row: span ${value} / span ${value};` } : null;
  }
  if (token.utility === 'col-start') return { decls: `grid-column-start: ${value};` };
  if (token.utility === 'col-end') return { decls: `grid-column-end: ${value};` };
  if (token.utility === 'row-start') return { decls: `grid-row-start: ${value};` };
  if (token.utility === 'row-end') return { decls: `grid-row-end: ${value};` };

  /* 子元素间距（Tailwind 的 space-x/y / divide-x/y 都走子选择器） */
  if (token.utility === 'space-x' || token.utility === 'space-y') {
    if (!token.arbitrary && value === 'reverse') {
      return { decls: 'margin-right: 0;', suffix: ' > :not([hidden]) ~ :not([hidden])' };
    }
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    const prop = token.utility === 'space-x' ? 'margin-left' : 'margin-top';
    return {
      decls: negative(`${prop}: ${len};`, token.negative),
      suffix: ' > :not([hidden]) ~ :not([hidden])'
    };
  }
  if (token.utility === 'divide-x' || token.utility === 'divide-y') {
    const width = value === '' ? '1px' : /^\d+$/.test(value) ? `${value}px` : null;
    if (!width) return null;
    const prop = token.utility === 'divide-x' ? 'border-left-width' : 'border-top-width';
    return { decls: `${prop}: ${width};`, suffix: ' > :not([hidden]) ~ :not([hidden])' };
  }
  if (token.utility === 'divide') {
    const hex = colorHex(value);
    if (!hex) return null;
    return { decls: `border-color: ${hex};`, suffix: ' > :not([hidden]) ~ :not([hidden])' };
  }

  /* 环（按钮/卡片常用） */
  if (token.utility === 'ring') {
    const hex = colorHex(value);
    if (hex) return { decls: `--wp-ring-color: ${hex};` };
    if (value === '') return { decls: 'box-shadow: 0 0 0 3px var(--wp-ring-color, rgb(59 130 246 / 0.5));' };
    const width = token.arbitrary ? value : /^\d+$/.test(value) ? `${value}px` : null;
    if (!width) return null;
    return { decls: `box-shadow: 0 0 0 ${width} var(--wp-ring-color, rgb(59 130 246 / 0.5));` };
  }

  /* 过渡时长 / 延迟 */
  if (token.utility === 'duration') {
    const raw = token.arbitrary ? value : /^\d+$/.test(value) ? `${value}ms` : null;
    return raw ? { decls: `transition-duration: ${raw};` } : null;
  }
  if (token.utility === 'delay') {
    const raw = token.arbitrary ? value : /^\d+$/.test(value) ? `${value}ms` : null;
    return raw ? { decls: `transition-delay: ${raw};` } : null;
  }

  /* 位移 / 缩放 / 旋转 */
  if (token.utility === 'translate-x' || token.utility === 'translate-y') {
    const len = lengthOf(value, token.arbitrary);
    if (!len) return null;
    const applied = negative(len, token.negative);
    const prop = token.utility === 'translate-x' ? '--wp-tx' : '--wp-ty';
    return { decls: `${prop}: ${applied}; transform: ${EXACT.transform.replace('transform: ', '')}` };
  }
  if (token.utility === 'scale') {
    const ratio = token.arbitrary ? value : `${Number(value) / 100}`;
    return { decls: `--wp-scale: ${ratio}; transform: ${EXACT.transform.replace('transform: ', '')}` };
  }
  if (token.utility === 'rotate') {
    return { decls: `--wp-rotate: ${token.negative ? '-' : ''}${value}deg; transform: ${EXACT.transform.replace('transform: ', '')}` };
  }

  /* z-index / opacity / order / line-clamp */
  if (token.utility === 'z') {
    const z = token.arbitrary ? value : /^\d+$/.test(value) ? value : null;
    return z ? { decls: `z-index: ${z};` } : null;
  }
  if (token.utility === 'opacity') {
    const ratio = token.arbitrary ? value : /^\d+$/.test(value) ? String(Number(value) / 100) : null;
    return ratio ? { decls: `opacity: ${ratio};` } : null;
  }
  if (token.utility === 'order') {
    const order = value === 'first' ? '-9999' : value === 'last' ? '9999' : value === 'none' ? '0' : /^\d+$/.test(value) ? value : null;
    return order ? { decls: `order: ${order};` } : null;
  }
  if (token.utility === 'line-clamp') {
    return /^\d+$/.test(value)
      ? { decls: `display: -webkit-box; -webkit-line-clamp: ${value}; -webkit-box-orient: vertical; overflow: hidden;` }
      : null;
  }

  /* 文本装饰颜色 */
  if (token.utility === 'decoration') {
    const hex = colorHex(value);
    return hex ? { decls: `text-decoration-color: ${hex};` } : null;
  }
  if (token.utility === 'outline') {
    if (value === 'none') return { decls: 'outline: 2px solid transparent; outline-offset: 2px;' };
    if (value === '') return { decls: 'outline-style: solid;' };
    const hex = colorHex(value);
    if (hex) return { decls: `outline-color: ${hex};` };
    const width = /^\d+$/.test(value) ? `${value}px` : null;
    return width ? { decls: `outline-width: ${width};` } : null;
  }
  if (token.utility === 'outline-offset') {
    const len = lengthOf(value, token.arbitrary);
    return len ? { decls: `outline-offset: ${len};` } : null;
  }

  return null;
}

function escapeClass(raw: string): string {
  return raw.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function selectorFor(token: UtilityToken): string | null {
  let selector = `.${escapeClass(token.raw)}`;

  for (const variant of token.variants) {
    const state = STATE_VARIANTS[variant];
    if (state) {
      selector += state;
      continue;
    }
    const pseudo = PSEUDO_CHILD[variant];
    if (pseudo) {
      selector += pseudo;
      continue;
    }
    const group = GROUP_VARIANTS[variant];
    if (group) {
      selector = `${group} ${selector}`;
      continue;
    }
    if (variant === 'dark') {
      selector += DARK_VARIANT;
      continue;
    }
    if (RESPONSIVE[variant]) continue;
    return null;
  }
  return selector;
}

/** 单条 class → 一条 CSS 规则（含 variants 包裹）；无法生成返回 null
 *
 * mode:
 * - `export`：落真媒体查询，给导出的 utilities.css / 指纹 iframe 用
 * - `canvas`（默认）：媒体查询改成画布断档属性选择器。画布宽度由 frame 的 maxWidth
 *   决定，`@media (min-width:…)` 跟浏览器窗口走，档位预览会失真。
 */
export function ruleForClass(raw: string, mode: 'canvas' | 'export' = 'export'): string | null {
  const token = parseUtilityClass(raw);
  if (!token) return null;

  /* container 是唯一需要多段媒体查询的类 */
  if (raw.replace(/^.*:/, '') === 'container') {
    const base = `.container { width: 100%; margin-left: auto; margin-right: auto; }`;
    const steps: Array<[number, number]> = [
      [640, 640],
      [768, 768],
      [1024, 1024],
      [1280, 1280],
      [1536, 1536]
    ];
    if (mode === 'export') {
      return [base, ...steps.map(([bp, width]) => `@media (min-width: ${bp}px) { .container { max-width: ${width}px; } }`)].join('\n');
    }
    // 画布：按预览档直接锁宽，宽度取该档窗口的上界
    const gated = BP_ORDER.map((bp) => `.wp-canvas[data-wp-bp="${bp}"] .container { max-width: ${PREVIEW_MAX[bp]}px; }`);
    return [base, ...gated, `.wp-canvas:not([data-wp-bp]) .container { max-width: ${PREVIEW_MAX.xl}px; }`].join('\n');
  }

  const resolved = resolveToken(token);
  if (!resolved) return null;

  const selector = selectorFor(token);
  if (!selector) return null;

  let decls = resolved.decls;
  // Tailwind 的边框能看见，靠的是 preflight 里 `border-style: solid`。
  // 这里没有 preflight，所以在设宽度的规则上补一条，否则 `border-t-2` 全是 0 宽。
  if (/border(-(top|right|bottom|left|inline-start|inline-end))?-width\s*:/.test(decls) && !decls.includes('border-style')) {
    decls += ' border-style: solid;';
  }
  if (token.important) {
    decls = decls.replace(/([^;]+);/g, (match) => `${match.trim().replace(/;$/, '')} !important;`);
  }

  const target = `${selector}${resolved.suffix ?? ''} { ${decls} }`;
  const queries = token.variants.map((v) => RESPONSIVE[v]).filter((q): q is string => Boolean(q));
  if (queries.length === 0) return target;

  const envQueries = token.variants.map((v) => ENV_QUERIES[v]).filter((q): q is string => Boolean(q));
  const widthVariants = token.variants.filter((v) => MIN_WIDTH[v] !== undefined || MAX_WIDTH[v] !== undefined);

  if (mode === 'export') {
    let css = target;
    for (const query of queries) css = `@media ${query} { ${css} }`;
    return css;
  }

  // 画布：宽度档翻成“当前预览档”的属性门槛，环境类查询（dark/print/motion）保持媒体查询
  const windows = widthVariants.length > 0 ? canvasWindows(widthVariants) : [...BP_ORDER, null];
  const rules = windows.map((bp) => `${bp ? `.wp-canvas[data-wp-bp="${bp}"] ` : '.wp-canvas:not([data-wp-bp]) '}${target}`);
  let out = rules.join('\n');
  for (const query of envQueries) out = `@media ${query} { ${out} }`;
  return out;
}

/** 预览档映射：自适应按桌面处理 */
const PREVIEW_MAX: Record<string, number> = { sm: 639, md: 1023, lg: 1279, xl: 99999 };
const BP_ORDER = ['sm', 'md', 'lg', 'xl'] as const;

/** 哪些预览档应当应用这条规则；null 表示“自适应”（无档 = 桌面） */
function canvasWindows(variants: string[]): Array<string | null> {
  let minApplies: Array<string | null> = [...BP_ORDER, null];
  let maxApplies: Array<string | null> = [...BP_ORDER, null];

  for (const variant of variants) {
    const min = MIN_WIDTH[variant];
    if (min !== undefined) {
      const allowed = (['sm', 'md', 'lg', 'xl'] as const).filter((bp) => PREVIEW_MAX[bp] >= min);
      minApplies = minApplies.filter((bp) => (bp === null ? true : allowed.includes(bp as (typeof allowed)[number])));
      continue;
    }
    const max = MAX_WIDTH[variant];
    if (max !== undefined) {
      const allowed = (['sm', 'md', 'lg', 'xl'] as const).filter((bp) => PREVIEW_MAX[bp] <= max);
      maxApplies = maxApplies.filter((bp) => (bp === null ? false : allowed.includes(bp as (typeof allowed)[number])));
    }
  }

  const merged = new Set<string | null>(minApplies.filter((bp) => maxApplies.includes(bp)));
  return [...merged];
}

const MIN_WIDTH: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 };
const MAX_WIDTH: Record<string, number> = { 'max-sm': 639, 'max-md': 767, 'max-lg': 1023, 'max-xl': 1279, 'max-2xl': 1535 };
const ENV_QUERIES: Record<string, string> = {
  print: 'print',
  'motion-safe': '(prefers-reduced-motion: no-preference)',
  'motion-reduce': '(prefers-reduced-motion: reduce)'
};

/** 批量生成 utility CSS：按类名排序，保证两次生成字节一致 */
export function generateUtilityCss(classNames: Iterable<string>, mode: 'canvas' | 'export' = 'export'): string {
  const unique = [...new Set(classNames)].sort();
  const rules: string[] = [];
  for (const raw of unique) {
    const rule = ruleForClass(raw, mode);
    if (rule) rules.push(rule);
  }
  return rules.join('\n');
}

export interface TailwindRuntimeHandle {
  /** 当前已生成的类名数量 */
  readonly size: number;
  /** 已识别出规则的类名数量 */
  readonly resolved: number;
  /** 见到但没有对应规则（拼错 / 未支持的类名） */
  unresolved(): string[];
  ensure(classes: Iterable<string>): void;
  /** 用当前页面的类名整体替换（删节点后画布与统计要跟着收敛） */
  replace(classes: Iterable<string>): void;
  snapshot(): string;
  dispose(): void;
}

/**
 * 在给定 document 上挂一个 `<style data-tw>`，按需增量生成工具类。
 * 画布用 canvas 模式（媒体查询按预览档翻译），导出与指纹用 export 模式（真媒体查询）。
 */
export function mountTailwindRuntime(doc: Document, mode: 'canvas' | 'export' = 'canvas'): TailwindRuntimeHandle {
  const style = doc.createElement('style');
  style.setAttribute('data-tw', '');
  doc.head.append(style);
  const seen = new Set<string>();
  // 编辑器自身的命名空间（wp-page / wp-n-* / wp-f-*）不是工具类，统计里不计
  const twSeen = (): string[] => [...seen].filter((raw) => !raw.startsWith('wp-'));

  const countResolved = (): number => {
    let n = 0;
    for (const raw of twSeen()) if (ruleForClass(raw, mode)) n += 1;
    return n;
  };

  return {
    get size() {
      return twSeen().length;
    },
    get resolved() {
      return countResolved();
    },
    unresolved() {
      return twSeen().filter((raw) => !ruleForClass(raw, mode)).sort();
    },
    ensure(classes: Iterable<string>) {
      let added = false;
      for (const raw of classes) {
        if (seen.has(raw)) continue;
        seen.add(raw);
        added = true;
      }
      if (added) style.textContent = generateUtilityCss(seen, mode);
    },
    replace(classes: Iterable<string>) {
      const next = new Set<string>();
      for (const raw of classes) if (raw) next.add(raw);
      if (next.size === seen.size) {
        let same = true;
        for (const raw of next) {
          if (!seen.has(raw)) {
            same = false;
            break;
          }
        }
        if (same) return;
      }
      seen.clear();
      for (const raw of next) seen.add(raw);
      style.textContent = generateUtilityCss(seen, mode);
    },
    snapshot() {
      return style.textContent ?? '';
    },
    dispose() {
      style.remove();
      seen.clear();
    }
  };
}
