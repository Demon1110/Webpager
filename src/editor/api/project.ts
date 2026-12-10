/**
 * 工程数据 API（对应 GrapesJS `editor.getProjectData / loadProjectData`）。
 *
 * 无头口径：读写都是纯数据（`Project` / JSON 字符串），不弹窗、不弹抽屉、不下载文件；
 * 需要覆盖当前编辑器时走 `load()`，校验与 UI 导入完全同一套（版本 / 页面数 / 节点上限 /
 * 样式集白名单），失败不覆盖当前工程。
 */
import type { Project } from '../model/types';
import type { ImportResult } from '../storage/projectIO';
import type { ProjectApi } from './contracts';

export interface ProjectHost {
  current(): Project;
  serialize(): string;
  importRaw(raw: string): ImportResult;
  validate(project: Project): ImportResult;
  apply(project: Project): void;
  download(): { blob: Blob; fileName: string };
}

export class ProjectManager implements ProjectApi {
  constructor(private readonly host: ProjectHost) {}

  /** 当前工程（只读快照，外部改它不会写回编辑器） */
  getData(): Project {
    return structuredClone(this.host.current());
  }

  /** 当前工程的 JSON 文本（用于插件自己上传 / 存档） */
  toJSON(pretty = true): string {
    return pretty ? JSON.stringify(this.getData(), null, 2) : JSON.stringify(this.getData());
  }

  /** 只校验不加载：返回错误码 / 文案，或解析后的工程 */
  fromJSON(raw: string): ImportResult {
    return this.host.importRaw(raw);
  }

  /** 校验 + 整体加载（含设备、组件类型、片段库折叠状态、旧实例展开） */
  load(input: string | Project): ImportResult {
    const result = typeof input === 'string' ? this.host.importRaw(input) : this.host.validate(input);
    if (!result.ok) return result;
    this.host.apply(result.project);
    return { ok: true, project: structuredClone(result.project) };
  }

  /** 导出用 Blob + 建议文件名（不触发下载） */
  exportFile(): { blob: Blob; fileName: string } {
    return this.host.download();
  }

  /** 方便浏览器里直接存文件 */
  download(): void {
    const { blob, fileName } = this.exportFile();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
