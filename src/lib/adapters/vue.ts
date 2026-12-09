/**
 * Vue 3 适配器（外部入口 `@demon1110/webpager/vue`）。
 *
 * 用 `defineComponent` + `h` 写，不依赖 SFC 编译：宿主的构建链是什么样都能用，
 * 本仓库也不需要引入 `@vitejs/plugin-vue`。
 *
 * ```vue
 * <WebpagerEditor :project="saved" :height="640" :mode="'readonly'" @ready="onReady" />
 * ```
 */
import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue';
import type { EditorMode } from '../../editor/core/mode';
import type { EditorInstance } from '../createEditor';
import { createEditorController, type EditorControllerOptions } from './controller';

export type AdaptableMode = Exclude<EditorMode, 'destroyed'>;

export const WebpagerEditor = defineComponent({
  name: 'WebpagerEditor',
  props: {
    /** 与 `createEditor` 的选项同构；不要在运行期整体替换（会重建实例） */
    options: { type: Object as PropType<Omit<EditorControllerOptions, 'mode'>>, default: () => ({}) },
    mode: { type: String as PropType<AdaptableMode>, default: 'edit' },
    height: { type: [Number, String] as PropType<number | string>, default: undefined }
  },
  emits: {
    ready: (instance: EditorInstance) => !!instance,
    'mode-change': (mode: EditorMode) => typeof mode === 'string'
  },
  setup(props, { emit, attrs }) {
    const host = ref<HTMLElement | null>(null);
    let controller: ReturnType<typeof createEditorController> | null = null;
    let off: (() => void) | null = null;

    onMounted(() => {
      if (!host.value) return;
      controller = createEditorController({ ...props.options, mode: props.mode });
      const instance = controller.attach(host.value);
      off = instance.mode.onChange(({ to }) => emit('mode-change', to));
      void instance.ready.then(() => emit('ready', instance));
    });

    // 受控模式：只调 setMode，不重建
    watch(
      () => props.mode,
      (next) => controller?.setMode(next)
    );

    onBeforeUnmount(() => {
      off?.();
      off = null;
      controller?.detach();
      controller = null;
    });

    return () =>
      h('div', {
        ...attrs,
        ref: host,
        style: [
          props.height === undefined
            ? null
            : { height: typeof props.height === 'number' ? `${props.height}px` : props.height },
          attrs.style
        ]
      });
  }
});

/**
 * 组合式版本：已有布局的宿主可以自己控制容器。
 *
 * ```ts
 * const { elRef, mode, setMode } = useWebpager({ project });
 * ```
 */
export function useWebpager(options: EditorControllerOptions = {}) {
  const controller = createEditorController(options);
  const mode = ref<EditorMode>(options.mode ?? 'edit');

  const elRef = (el: HTMLElement | null): void => {
    if (!el) {
      controller.detach();
      return;
    }
    const instance = controller.attach(el);
    mode.value = instance.mode.mode;
    instance.mode.onChange(({ to }) => {
      mode.value = to;
    });
  };

  return {
    elRef,
    mode,
    controller,
    setMode: (next: AdaptableMode) => controller.setMode(next)
  };
}

export default WebpagerEditor;