/**
 * 图片选择弹窗的内容（素材网格 + 上传入口）。
 *
 * 只产 HTML：宿主负责开弹窗、绑事件、决定选中后替换哪张图。
 * 之所以单独成文件：这段模板与「素材库面板」的卡片长得像但语义不同
 * （这里点一下就是替换，面板里点一下是插入），混在一处容易改错。
 */
import type { AssetMeta } from '../model/types';
import { escapeAttr, escapeHtml } from '../util/escape';
import type { Translate } from './inspector';

export interface ImagePickerInput {
  t: Translate;
  assets: AssetMeta[];
  /** 预览地址解析（object URL / 外链），拿不到就画占位 */
  srcOf(id: string): string;
}

export function imagePickerHtml(input: ImagePickerInput): string {
  const { t, assets, srcOf } = input;
  const tiles = assets
    .map((asset) => {
      const src = srcOf(asset.id);
      return `<button type="button" class="wp-img-pick" data-pick-asset="${escapeAttr(asset.id)}" title="${escapeAttr(
        t('使用这张图片')
      )}">
          <span class="wp-img-pick-thumb">${src ? `<img src="${escapeAttr(src)}" alt="${escapeAttr(asset.alt)}" loading="lazy">` : '▧'}</span>
          <span class="wp-img-pick-name">${escapeHtml(asset.fileName)}</span>
        </button>`;
    })
    .join('');
  return `<div class="wp-img-picker">
      <div class="wp-img-picker-head">
        <button type="button" class="wp-btn wp-btn--sm" id="wp-img-pick-upload">${t('上传新图片')}</button>
        <span class="wp-empty-hint">${t('支持 PNG / JPEG / WebP / SVG，位图自动转 WebP；同一张图不会存两份。')}</span>
      </div>
      ${
        assets.length
          ? `<div class="wp-img-picker-grid">${tiles}</div>`
          : `<p class="wp-empty-hint">${t('素材库还没有图片，先上传一张吧。')}</p>`
      }
    </div>`;
}