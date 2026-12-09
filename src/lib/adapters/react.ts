/**
 * React 适配器（外部入口 `@demon1110/webpager/react`）。
 *
 * 只依赖 `react` 的 hooks 和 `createElement`，不用 JSX —— 这样本仓库的
 * `tsconfig` 不需要打开 `jsx`，也不会给宿主塞一个 `.tsx` 的构建要求。
 *
 * ```tsx
 * import { WebpagerEditor } from '@demon1110/webpager/react';
 * <WebpagerEditor height={640} mode={readonly ? 'readonly' : 'edit'} project={saved} />
 * ```
 */
import {
    createElement,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type ReactElement
} from 'react';
import type { EditorMode } from '../../editor/core/mode';
import type { EditorInstance } from '../createEditor';
import { createEditorController, type EditorControllerOptions } from './controller';

export type AdaptableMode = Exclude<EditorMode, 'destroyed'>;

export interface WebpagerEditorProps extends Omit<EditorControllerOptions, 'mode'> {
  /** 受控模式：值变化时调用 `setMode`，不会重建实例 */
  mode?: AdaptableMode;
  className?: string;
  style?: CSSProperties;
  /** 容器高度，数字按 px 处理（编辑器需要明确高度才能铺满三栏） */
  height?: number | string;
  onReady?: (instance: EditorInstance) => void;
  /** 模式变化回调（无论由 props 还是编辑器内部触发） */
  onModeChange?: (mode: EditorMode) => void;
}

function heightStyle(height: number | string | undefined): CSSProperties {
  if (height === undefined) return {};
  return { height: typeof height === 'number' ? `${height}px` : height };
}

export function WebpagerEditor(props: WebpagerEditorProps): ReactElement {
  const { mode = 'edit', className, style, height, onReady, onModeChange, ...options } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ReturnType<typeof createEditorController> | null>(null);
  // 首次渲染时的选项就固定下来：改 plugins / project 需要换 key 重建实例
  const initial = useMemo(() => options, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = createEditorController({ ...initial, mode });
    controllerRef.current = controller;
    const instance = controller.attach(host);
    const off = instance.mode.onChange(({ to }) => onModeChange?.(to));
    void instance.ready.then(() => onReady?.(instance));
    return () => {
      off();
      controller.detach();
      controllerRef.current = null;
    };
    // 依赖故意为空：实例只创建一次，模式变化走下面的 effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setMode(mode);
  }, [mode]);

  return createElement('div', {
    ref: hostRef,
    className,
    style: { ...heightStyle(height), ...style }
  });
}

/**
 * 无 UI 版本：自己控制挂载点，适合已有布局体系的宿主。
 *
 * ```tsx
 * const { ref, instance } = useWebpager({ project, injectStyles: true });
 * return <div ref={ref} style={{ height: 600 }} />;
 * ```
 */
export function useWebpager(options: EditorControllerOptions = {}): {
  ref: (el: HTMLDivElement | null) => void;
  instance: EditorInstance | null;
  mode: EditorMode;
  setMode: (mode: AdaptableMode) => void;
} {
  const [instance, setInstance] = useState<EditorInstance | null>(null);
  const [mode, setModeState] = useState<EditorMode>(options.mode ?? 'edit');
  const controllerRef = useRef<ReturnType<typeof createEditorController> | null>(null);
  const offRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const controller = createEditorController(options);
    controllerRef.current = controller;
    return () => {
      offRef.current?.();
      offRef.current = null;
      controller.detach();
      controllerRef.current = null;
      setInstance(null);
    };
    // 与 WebpagerEditor 一致：只建一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ref = (el: HTMLDivElement | null): void => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (!el) {
      offRef.current?.();
      offRef.current = null;
      controller.detach();
      setInstance(null);
      return;
    }
    if (controller.instance) return;
    const created = controller.attach(el);
    // 订阅必须等实例建好之后再挂（attach 之前 `controller.instance` 还是 null）
    offRef.current = created.mode.onChange(({ to }) => setModeState(to));
    setInstance(created);
    setModeState(created.mode.mode);
  };

  return {
    ref,
    instance,
    mode,
    setMode: (next) => {
      controllerRef.current?.setMode(next);
      setModeState(next);
    }
  };
}