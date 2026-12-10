/**
 * 文件导入（视图层）：工程 JSON / 单图 / 批量素材三组 `<input type="file">` 的接线。
 *
 * 从 app.ts 的 `bindChrome` 抽出。这一层只做「取文件 → 交给宿主 → 按结果给反馈」，
 * 校验、应用工程、素材去重仍在 app.ts（那里有 project / Assets / 撤销栈）。
 *
 * 抽出的理由：三组输入的处理结构相同（清空 value → 读文件 → 成败两种反馈），
 * 却各自散落在壳层里，读 `bindChrome` 时很难一眼看出「外壳绑定」到哪儿结束。
 */
import { View } from './View';
import { importBitmapFile, importSvgFile, type ImportedAsset } from '../assets/importAsset';

/** 抽屉条目：与 `showDrawer` 的入参形状一致 */
export interface IntakeDrawerItem {
  title: string;
  body: string;
  tone?: 'warn' | 'error';
}

export interface FileIntakeHost {
  t(path: string, params?: Record<string, string | number>): string;
  toast(message: string): void;
  drawer(title: string, items: IntakeDrawerItem[]): void;
  /** 校验并应用工程 JSON；失败时带回错误码与文案，由本层决定怎么展示 */
  loadProject(raw: string): { ok: true; migrated: number } | { ok: false; code: string; message: string };
  /** 加入素材库（内容指纹去重），`deduped` 表示命中已有素材 */
  addAsset(imported: ImportedAsset): Promise<{ id: string; deduped: boolean }>;
  /** 取出并清空「更换图片」目标：非空时图片直接替换该节点 */
  takeImageTarget(): string | null;
  replaceImage(nodeId: string, assetId: string): void;
  insertAsset(assetId: string): void;
  closeDialog(): void;
  /** 素材变动后落盘并刷新左栏 */
  assetsChanged(): void;
}

export class FileIntakeView extends View<void, FileIntakeHost> {
  /** 绑定三个隐藏的文件输入框（容器持久，只绑一次） */
  bind(root: HTMLElement): void {
    this.clearListeners();
    const json = root.querySelector<HTMLInputElement>('#wp-file-json');
    if (json) this.on(json, 'change', () => void this.onProjectPicked(json));
    const image = root.querySelector<HTMLInputElement>('#wp-file-image');
    if (image) this.on(image, 'change', () => void this.onImagePicked(image));
    const assets = root.querySelector<HTMLInputElement>('#wp-file-asset');
    if (assets) this.on(assets, 'change', () => void this.onAssetsPicked(assets));
  }

  // ---------- 工程 JSON ----------

  private async onProjectPicked(input: HTMLInputElement): Promise<void> {
    const host = this.host;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const result = host.loadProject(await file.text());
    if (result.ok) {
      host.toast(
        result.migrated > 0
          ? host.t('工程已导入，{count} 个旧片段实例已展开为可编辑节点', { count: result.migrated })
          : '工程已导入'
      );
      return;
    }
    if (result.code === 'E-RESTRICTED') {
      host.drawer(host.t('导入被拒绝'), [
        {
          title: 'restricted',
          body: host.t(
            '受限模式不接受含 Tailwind 类的工程：这些类在导出时不产出 utilities.css，页面会掉样式。请换一个不含 Tailwind 类的工程，或在运行时恢复后重试。'
          ),
          tone: 'error'
        }
      ]);
      return;
    }
    host.drawer('导入失败', [{ title: result.code, body: result.message, tone: 'error' }]);
  }

  // ---------- 单图（插入或替换） ----------

  private async onImagePicked(input: HTMLInputElement): Promise<void> {
    const host = this.host;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const { id } = await host.addAsset(await readImage(file));
      const target = host.takeImageTarget();
      if (target) {
        host.replaceImage(target, id);
        host.closeDialog();
        return;
      }
      host.insertAsset(id);
      host.toast(host.t('图片已加入素材'));
    } catch (error) {
      host.drawer('图片导入失败', [{ title: String(error), body: '单图上限 20MB，位图统一转 webp。', tone: 'error' }]);
    }
  }

  // ---------- 批量素材 ----------

  private async onAssetsPicked(input: HTMLInputElement): Promise<void> {
    const host = this.host;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;

    let added = 0;
    let deduped = 0;
    for (const file of files) {
      try {
        const result = await host.addAsset(await readImage(file));
        if (result.deduped) deduped += 1;
        else added += 1;
      } catch (error) {
        host.toast(`「${file.name}」导入失败：${String(error)}`);
      }
    }
    if (!added && !deduped) return;
    host.assetsChanged();
    host.toast(
      deduped
        ? host.t('已加入素材库：新增 {count} 张，另有 {dup} 张与现有素材相同', { count: added, dup: deduped })
        : host.t('已加入素材库', { count: added })
    );
  }

  protected override onRender(): void {
    /* 输入框在 shell 模板里，本 View 只负责接线 */
  }
}

/** SVG 走原样导入（保留矢量与可编辑路径），其余按位图转 webp */
async function readImage(file: File): Promise<ImportedAsset> {
  return file.type === 'image/svg+xml' ? importSvgFile(file) : importBitmapFile(file);
}
