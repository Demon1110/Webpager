/**
 * 检查器「图片」段：一次把图片来源讲清楚——**从素材库挑，还是手填链接**。
 *
 * 两条来源互斥，切换规则写在这里（而不是散在宿主里）：
 * - 手填链接 → 清掉 `assetId`，`src` 落 `attrs.src`，alt 跟着进 `attrs.alt`；
 * - 从素材库挑 → 由宿主换成带 `assetId` 的节点，`attrs.src` 一并清空。
 *
 * 视图只产 HTML，写入由下面 `bindImageSection` 的宿主回调完成，
 * 这样这一段的交互能单独测（见 `tests/image-source.test.ts`）。
 */
import type { AssetMeta, ElementNode } from '../../model/types';
import { escapeAttr, escapeHtml } from '../../util/escape';
import type { Translate } from '../inspector';

export interface ImageSectionInput {
  t: Translate;
  node: ElementNode;
  /** 节点的 `assetId` 对应素材；手填链接的图没有 */
  asset: AssetMeta | null;
  /** 选中的不是 img 但子树里只有一张图（figure 场景） */
  imageReplaceable: boolean;
}

export interface ImageSectionHost {
  node: ElementNode;
  asset: AssetMeta | null;
  /** 改素材的 alt / altStatus（宿主负责持久化与重绘） */
  patchAsset(id: string, patch: { alt?: string; altStatus?: AssetMeta['altStatus'] }): void;
  /** 改图片地址：非空 = 切到外链模式；空串 = 清掉手填链接 */
  setSrc(src: string): void;
  /** 手填链接模式下的 alt：写 `attrs.alt`，空串 = 删属性 */
  setAlt(alt: string): void;
  /** 手填链接模式下标成装饰性：`alt=""` + `role="presentation"` */
  markDecorative(): void;
  /** 打开素材选择弹窗 */
  pick(): void;
  /** 重绘检查器（按钮改完 alt 状态后刷新 chip） */
  rerender(): void;
}

/** 手填链接模式下 alt 存在 `attrs.alt`，素材模式下存在 `AssetMeta.alt` */
export function currentAlt(node: ElementNode, asset: AssetMeta | null): string {
  return asset ? asset.alt : node.attrs['alt'] ?? '';
}

/** 手填链接模式下 alt 该不该报错：空 alt 且没有明确声明装饰性 */
export function altNeedsAttention(node: ElementNode, asset: AssetMeta | null): boolean {
  if (asset) return asset.altStatus === 'pending';
  return !node.attrs['alt'] && node.attrs['role'] !== 'presentation' && node.attrs['aria-hidden'] !== 'true';
}

export function imageSectionHtml(input: ImageSectionInput): string {
  const { t, node, asset, imageReplaceable } = input;
  if (node.tag !== 'img' && !imageReplaceable) return '';

  const src = asset ? asset.sourceUrl ?? '' : node.attrs['src'] ?? '';
  const sourceChip = asset
    ? `<span class="wp-chip" title="${escapeAttr(asset.fileName)}">${t('素材')}：${escapeHtml(asset.fileName)}</span>`
    : src
      ? `<span class="wp-chip">${t('外部链接')}</span>`
      : `<span class="wp-chip wp-chip--error">${t('还没有图片')}</span>`;
  const dims = asset
    ? `<span class="wp-chip">${asset.width && asset.height ? `${asset.width}×${asset.height}` : 'SVG'}${
        asset.bytes ? ` · ${Math.max(1, Math.round(asset.bytes / 1024))}KB` : ''
      }</span>`
    : '';
  const alt = currentAlt(node, asset);
  const altChip = asset
    ? `<span class="wp-chip ${asset.altStatus === 'pending' ? 'wp-chip--error' : ''}">alt：${asset.altStatus}</span>`
    : `<span class="wp-chip ${altNeedsAttention(node, asset) ? 'wp-chip--error' : ''}">alt：${
        alt || (node.attrs['role'] === 'presentation' || node.attrs['aria-hidden'] === 'true' ? 'decorative' : '缺失')
      }</span>`;

  return `<details class="wp-section" open><summary>${t('section.image')}</summary><div class="wp-section-body">
      <div class="wp-row wp-img-source-row">${sourceChip}${dims}
        <button class="wp-btn wp-btn--sm" type="button" id="wp-img-pick">${t('从素材库选')}</button>
      </div>
      <label class="wp-field"><span>${t('图片链接')}</span>
        <input class="wp-input" id="wp-img-src" type="text" spellcheck="false" inputmode="url"
          value="${escapeAttr(src)}" placeholder="https://…"></label>
      <span class="wp-empty-hint">${t(
        '填链接就用外链（素材库那条例不再生效）；从素材库选图会清掉手填链接。'
      )}</span>
      <label class="wp-field"><span>${t('替代文本（alt）')}</span>
        <input class="wp-input" id="wp-alt" value="${escapeAttr(alt)}"></label>
      <div class="wp-row">
        ${
          asset
            ? `<button class="wp-btn" type="button" id="wp-alt-ok">${t('标记已确认')}</button>
               <button class="wp-btn" type="button" id="wp-alt-deco">${t('装饰性')}</button>`
            : `<button class="wp-btn" type="button" id="wp-alt-deco">${t('标为装饰性')}</button>`
        }
      </div>
      ${altChip}
    </div></details>`;
}

/**
 * 绑定图片段。作用域收在 `inspector` 元素上，重绘后重新调用即可（幂等）。
 *
 * 只挂 `change` 不挂 `input`：链接与 alt 都是「改完再提交」，
 * 每敲一个字就进撤销栈会把一次编辑拆成十几步。
 */
export function bindImageSection(inspector: HTMLElement, host: ImageSectionHost): void {
  const srcInput = inspector.querySelector<HTMLInputElement>('#wp-img-src');
  srcInput?.addEventListener('change', () => {
    const next = srcInput.value.trim();
    if (host.asset && next === (host.asset.sourceUrl ?? '')) return;
    host.setSrc(next);
  });

  const altInput = inspector.querySelector<HTMLInputElement>('#wp-alt');
  altInput?.addEventListener('change', () => {
    if (host.asset) host.patchAsset(host.asset.id, { alt: altInput.value });
    else host.setAlt(altInput.value);
  });

  inspector.querySelector('#wp-img-pick')?.addEventListener('click', () => host.pick());

  inspector.querySelector('#wp-alt-ok')?.addEventListener('click', () => {
    if (!host.asset) return;
    host.patchAsset(host.asset.id, { alt: altInput?.value ?? '', altStatus: 'confirmed' });
    host.rerender();
  });

  inspector.querySelector('#wp-alt-deco')?.addEventListener('click', () => {
    if (host.asset) host.patchAsset(host.asset.id, { alt: '', altStatus: 'decorative' });
    else host.markDecorative();
    host.rerender();
  });
}