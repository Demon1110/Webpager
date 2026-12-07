/**
 * 编辑器生命周期状态机（核心层，无 DOM 依赖）。
 *
 * 阶段（对齐 GrapesJS 的 init → plugins → onLoad → postLoad → ready，但更显式）：
 *
 *   created ─ init ─ beforeLoad ─ load ─ ready ─ destroyed
 *
 * - `created`：配置合并完成，DOM 尚未搭建
 * - `init`：外壳 / 运行时 / 拖拽 / 事件绑定就绪，插件此时已激活
 * - `beforeLoad`：加载工程数据之前（可注册导入迁移、改写默认工程）
 * - `load`：工程数据已就绪（本地存档或传入工程），首屏已渲染
 * - `ready`：可交互，外部可以安全调用命令与读写工程
 * - `destroyed`：资源已释放，之后的 `advance` 一律拒绝
 *
 * 只允许单向前进；重复进入同一阶段返回 false，跳过阶段抛错（配置错误应尽早暴露）。
 */
export const LIFECYCLE_STAGES = ['created', 'init', 'beforeLoad', 'load', 'ready', 'destroyed'] as const;

export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number];

export class Lifecycle {
  private currentStage: LifecycleStage = 'created';
  private readonly listeners = new Map<LifecycleStage, Set<() => void>>();
  private readonly trail: LifecycleStage[] = ['created'];

  get current(): LifecycleStage {
    return this.currentStage;
  }

  /** 经过的阶段（含当前），便于诊断 */
  get history(): LifecycleStage[] {
    return [...this.trail];
  }

  is(stage: LifecycleStage): boolean {
    return this.currentStage === stage;
  }

  /** 是否已到达（含越过）某阶段 */
  atLeast(stage: LifecycleStage): boolean {
    return this.index(this.currentStage) >= this.index(stage);
  }

  /**
   * 推进到下一阶段。允许跨阶段（例如自定义无存档启动直接到 ready）。
   * @returns 是否真的发生了推进
   */
  advance(next: LifecycleStage): boolean {
    if (next === this.currentStage) return false;
    if (this.currentStage === 'destroyed') {
      throw new Error('编辑器已销毁，不能再推进生命周期');
    }
    const from = this.index(this.currentStage);
    const to = this.index(next);
    if (to < from) {
      throw new Error(`生命周期只能前进：${this.currentStage} → ${next}`);
    }
    this.currentStage = next;
    this.trail.push(next);
    for (const listener of [...(this.listeners.get(next) ?? [])]) listener();
    return true;
  }

  /** 监听进入某阶段；若已经在该阶段或之后，立即执行一次 */
  on(stage: LifecycleStage, listener: () => void): () => void {
    const set = this.listeners.get(stage) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(stage, set);
    if (this.atLeast(stage) && stage !== 'destroyed') listener();
    return () => {
      set.delete(listener);
    };
  }

  reset(): void {
    this.currentStage = 'created';
    this.trail.length = 0;
    this.trail.push('created');
    this.listeners.clear();
  }

  private index(stage: LifecycleStage): number {
    return LIFECYCLE_STAGES.indexOf(stage);
  }
}
