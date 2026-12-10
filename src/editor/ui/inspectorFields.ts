/**
 * 检查器字段绑定（视图层）：断点隐藏 / 模板参数 / 动画 / 间距意图 / 色板 / 图片区。
 *
 * 从 app.ts 的 `bindInspector` 抽出。这一段的特征是「一大批同构的 change 监听」：
 * 每个监听只做两件事——从 DOM 读值、把值写进节点。抽出来后模板（inspector-sections）
 * 与绑定在同一层，app.ts 只剩「装配 + 业务写入口」。
 *
 * 分工：
 * - 本 View 只读 DOM、算值、调宿主；
 * - `updateNode`（可撤销）/ `previewProp`（键入即预览）等语义仍由 app.ts 定义。
 */
import type { AnimSpec, AssetMeta, ElementNode, PropValue, SpacingToken, StyleIntent } from '../model/types';
import type { AssetUpdate } from '../model/assets';
import { defaultAnim } from '../motion/motion';
import { bindImageSection } from './inspector-sections/image';
import { View } from './View';

/** 面板参数（只用到 key 与类型，避免把片段注册表拉进视图层） */
export interface InspectorParamSpec {
  key: string;
  type?: string;
}

export interface InspectorFieldsHost {
  inspector(): HTMLElement;
  /** 断点顺序：`hidden` 数组按设备表重排，导出/样式生成依赖这个顺序 */
  breakpointIds(): string[];
  updateNode(nodeId: string, mutate: (clone: ElementNode) => void, undo?: boolean): void;
  /** 键入即预览：直接改当前节点并重绘，不逐键入入撤销栈 */
  previewProp(nodeId: string, key: string, value: PropValue): void;
  insertFragment(fragmentId: string, containerId: string): void;
  openImageReplaceDialog(nodeId: string): void;
  openSaveFragmentDialog(nodeId: string): void;
  /** 可作为「更换图片」目标时返回目标节点 id */
  imageTarget(nodeId: string): string | null;
  assetById(assetId: string): AssetMeta | null;
  patchedAsset(id: string, patch: AssetUpdate): void;
  setImageSrc(nodeId: string, src: string, alt: string): void;
  rerender(): void;
}

export class InspectorFieldsView extends View<void, InspectorFieldsHost> {
  /**
   * 绑定当前检查器里所有字段。
   * `params` 是片段/组件参数声明，用来决定 prop 输入框的取值类型。
   */
  bind(node: ElementNode, params: InspectorParamSpec[]): void {
    this.clearListeners();
    this.bindHidden(node);
    this.bindProps(node, params);
    this.bindAnim(node);
    this.bindIntent(node);
    this.bindSwatches(node);
    this.bindNotices(node);
    this.bindImage(node);
  }

  /** 断点隐藏：勾选即写入 node.hidden（走 updateNode，可撤销） */
  private bindHidden(node: ElementNode): void {
    const host = this.host;
    const order = host.breakpointIds();
    for (const input of host.inspector().querySelectorAll<HTMLInputElement>('[data-hidden]')) {
      const breakpoint = input.dataset.hidden!;
      this.on(input, 'change', () => {
        host.updateNode(
          node.id,
          (clone) => {
            const next = new Set(clone.hidden ?? []);
            if (input.checked) next.add(breakpoint);
            else next.delete(breakpoint);
            const ordered = order.filter((bp) => next.has(bp));
            if (ordered.length > 0) clone.hidden = ordered;
            else delete clone.hidden;
          },
          true
        );
      });
    }
  }

  /** 模板参数：input 事件即时预览，change 事件落一次可撤销的提交 */
  private bindProps(node: ElementNode, params: InspectorParamSpec[]): void {
    const host = this.host;
    const inputs = host
      .inspector()
      .querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-prop]');
    for (const input of inputs) {
      const key = input.dataset.prop!;
      const spec = params.find((param) => param.key === key);
      const readValue = (): PropValue => {
        if (spec?.type === 'number') return Number(input.value);
        if (spec?.type === 'boolean') return (input as HTMLInputElement).checked;
        if (spec?.type === 'richText') return { html: input.value };
        return input.value;
      };
      this.on(input, 'input', () => host.previewProp(node.id, key, readValue()));
      this.on(input, 'change', () => {
        const value = readValue();
        host.updateNode(node.id, (clone) => {
          clone.props = { ...(clone.props ?? {}), [key]: value };
        });
      });
    }
  }

  private bindAnim(node: ElementNode): void {
    const host = this.host;
    for (const field of host.inspector().querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-anim]')) {
      this.on(field, 'change', () => {
        const key = field.dataset.anim!;
        if (key === 'preset') {
          const preset = field.value as AnimSpec['preset'] | '';
          host.updateNode(node.id, (clone) => {
            clone.anim = preset ? { ...(clone.anim ?? defaultAnim()), preset } : null;
          });
          return;
        }
        host.updateNode(node.id, (clone) => {
          if (!clone.anim) return;
          const anim = { ...clone.anim };
          if (key === 'trigger') anim.trigger = field.value as AnimSpec['trigger'];
          else if (key === 'easing') anim.easing = field.value as AnimSpec['easing'];
          else if (key === 'once') anim.once = (field as HTMLInputElement).checked;
          else if (key === 'delayMs') anim.delayMs = clampRound(field.value, 0, 2000);
          else if (key === 'durationMs') anim.durationMs = clampRound(field.value, 200, 1200);
          clone.anim = anim;
        });
      });
    }
  }

  /** 间距意图：空值表示「不设置」，要从 intent 里删掉而不是写空串 */
  private bindIntent(node: ElementNode): void {
    const host = this.host;
    for (const select of host.inspector().querySelectorAll<HTMLSelectElement>('[data-intent]')) {
      this.on(select, 'change', () => {
        const key = select.dataset.intent as keyof StyleIntent;
        const value = select.value as SpacingToken;
        host.updateNode(node.id, (clone) => {
          const intent = { ...(clone.intent ?? {}) } as Record<string, unknown>;
          if (value) intent[key] = value;
          else delete intent[key];
          clone.intent = intent as StyleIntent;
        });
      });
    }

    for (const input of host.inspector().querySelectorAll<HTMLInputElement>('[data-intent-color]')) {
      this.on(input, 'change', () => {
        const key = input.dataset.intentColor;
        host.updateNode(node.id, (clone) => {
          const intent = { ...(clone.intent ?? {}) };
          if (key === 'background') intent.background = { type: 'color', value: input.value };
          else intent.textColor = input.value;
          clone.intent = intent;
        });
      });
    }
  }

  private bindSwatches(node: ElementNode): void {
    const host = this.host;
    for (const swatch of host.inspector().querySelectorAll<HTMLElement>('[data-swatch]')) {
      this.on(swatch, 'click', () => {
        host.updateNode(node.id, (clone) => {
          clone.intent = { ...(clone.intent ?? {}), textColor: swatch.dataset.swatch! };
        });
      });
    }
  }

  /** 「组件已降级」提示条：一键补片段 / 一键消掉提示 */
  private bindNotices(node: ElementNode): void {
    const host = this.host;
    for (const btn of host.inspector().querySelectorAll<HTMLElement>('[data-deinteracted-snippet]')) {
      this.on(btn, 'click', () => host.insertFragment(btn.dataset.deinteractedSnippet!, node.id));
    }
    const dismiss = host.inspector().querySelector<HTMLElement>('[data-deinteracted-dismiss]');
    if (dismiss) {
      this.on(dismiss, 'click', () => {
        host.updateNode(node.id, (clone) => {
          delete clone.deinteracted;
        });
      });
    }
  }

  /** 图片区：只有 `img` 或可解析到图片的节点才绑定 */
  private bindImage(node: ElementNode): void {
    const host = this.host;
    const replace = host.inspector().querySelector<HTMLElement>('[data-action="replace-image"]');
    if (replace) this.on(replace, 'click', () => host.openImageReplaceDialog(node.id));
    const save = host.inspector().querySelector<HTMLElement>('[data-action="save-fragment"]');
    if (save) this.on(save, 'click', () => host.openSaveFragmentDialog(node.id));

    if (node.tag !== 'img' && !host.imageTarget(node.id)) return;
    const altInput = host.inspector().querySelector<HTMLInputElement>('#wp-alt');
    bindImageSection(host.inspector(), {
      node,
      asset: node.assetId ? host.assetById(node.assetId) : null,
      patchAsset: (id, patch) => host.patchedAsset(id, patch),
      setSrc: (src) => host.setImageSrc(node.id, src, altInput?.value ?? ''),
      setAlt: (alt) =>
        host.updateNode(node.id, (clone) => {
          if (alt) clone.attrs.alt = alt;
          else delete clone.attrs.alt;
        }),
      markDecorative: () =>
        host.updateNode(node.id, (clone) => {
          clone.attrs.alt = '';
          clone.attrs.role = 'presentation';
        }),
      pick: () => host.openImageReplaceDialog(node.id),
      rerender: () => host.rerender()
    });
  }

  protected override onRender(): void {
    /* 字段由 renderInspector 出 HTML，本 View 只负责绑定 */
  }
}

/** 毫秒值按 50ms 量化并夹到区间内（滑杆与手输统一走这里） */
function clampRound(raw: string, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(Number(raw) / 50) * 50));
}
