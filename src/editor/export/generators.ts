/**
 * 代码生成器注册表（对应 GrapesJS `code_manager` 的 generator 注册：`addGenerator('css', ...)`）。
 *
 * v1 的 `exportProject` 把 html / css / js / assets 全写死在一个函数里，插件想多产一个文件
 * （robots.txt、sitemap.xml、自定义预渲染页）只能改这个函数。这里抽出接口：
 *
 * - 每个生成器声明 `kind`（html/css/js/json/asset），导出后按扩展名统计 CSS/JS 体积，
 *   体积红线（W-CSS-BYTES / E-CSS-BYTES）自然把插件产物也算进去；
 * - 生成器只拿只读上下文（项目 + 已渲染的页面 HTML + 导出选项），返回新文件，不改别人的产物；
 * - 同 id 覆盖，返回取消注册函数，插件 destroy 时自动撤销（与其它注册表一致）。
 */
import type { Project } from '../model/types';

export interface GeneratedFile {
  path: string;
  content: string | Uint8Array;
}

export interface GeneratorContext {
  project: Project;
  /** 页面 id → 已渲染的整页 HTML（`<html>…</html>`） */
  htmlByPage: Map<string, string>;
  /** 导出选项透传：baseCss / utilitiesCss / runtimeMode 等 */
  options: Readonly<Record<string, unknown>>;
}

export type GeneratorKind = 'html' | 'css' | 'js' | 'json' | 'asset';

export interface CodeGenerator {
  id: string;
  label: string;
  kind: GeneratorKind;
  /** 数字小的先跑 */
  priority?: number;
  /** 返回 null / [] 表示这次不产出（例如功能开关关闭） */
  generate(ctx: GeneratorContext): GeneratedFile[] | null;
}

export class CodeGeneratorRegistry {
  private generators = new Map<string, CodeGenerator>();

  register(generator: CodeGenerator): () => void {
    this.generators.delete(generator.id);
    this.generators.set(generator.id, generator);
    return () => this.generators.delete(generator.id);
  }

  unregister(id: string): void {
    this.generators.delete(id);
  }

  has(id: string): boolean {
    return this.generators.has(id);
  }

  list(): { id: string; label: string; kind: GeneratorKind }[] {
    return [...this.generators.values()]
      .sort((left, right) => (left.priority ?? 0) - (right.priority ?? 0))
      .map((generator) => ({ id: generator.id, label: generator.label, kind: generator.kind }));
  }

  /** 跑所有生成器；单个失败只报错，不影响导出 */
  run(ctx: GeneratorContext): GeneratedFile[] {
    const out: GeneratedFile[] = [];
    for (const generator of [...this.generators.values()].sort(
      (left, right) => (left.priority ?? 0) - (right.priority ?? 0)
    )) {
      try {
        const files = generator.generate(ctx);
        if (files) out.push(...files);
      } catch (error) {
        console.warn(`[webpager] 生成器 ${generator.id} 失败`, error);
      }
    }
    return out;
  }

  clear(): void {
    this.generators.clear();
  }
}
