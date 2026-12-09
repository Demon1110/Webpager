/**
 * 素材库「从链接添加」入口的绑定。
 *
 * 放在独立模块而不是宿主里：这是一段完整的表单行为（回车、校验、忙态、错误提示），
 * 宿主只需要给一句「拿到 URL 了，去做入库」。
 */
export interface AssetUrlIntakeHost {
  /** 作用域根（编辑器根元素）；用容器委托，面板重绘后不用重绑 */
  root(): HTMLElement;
  /** 入库（含校验与提示）；抛错时由这里兜住并回写到输入框 */
  submit(url: string): Promise<void>;
  /** 本地化文案 */
  t(path: string): string;
}

/**
 * 绑定一次即可（面板内容重绘不影响：监听挂在稳定的 `#wp-frag-list` 容器上）。
 * 只在 `assets` 面板里有这两个元素，其他面板点了也不会命中。
 */
export function bindAssetUrlIntake(host: AssetUrlIntakeHost): () => void {
  const root = host.root();
  const container = root.querySelector<HTMLElement>('#wp-frag-list');
  if (!container) return () => undefined;

  let busy = false;

  const run = async (input: HTMLInputElement, button: HTMLElement | null): Promise<void> => {
    const url = input.value.trim();
    if (!url || busy) return;
    busy = true;
    input.removeAttribute('aria-invalid');
    button?.setAttribute('disabled', 'true');
    try {
      await host.submit(url);
      input.value = '';
    } catch (error) {
      // 校验失败把原因写在输入框下方，比 toast 更容易看到
      input.setAttribute('aria-invalid', 'true');
      input.title = error instanceof Error ? error.message : String(error);
      const hint = container.querySelector<HTMLElement>('#wp-asset-url-hint');
      if (hint) hint.textContent = input.title;
    } finally {
      busy = false;
      button?.removeAttribute('disabled');
    }
  };

  const onClick = (event: Event): void => {
    const target = event.target as HTMLElement;
    if (!target.closest('#wp-asset-url-add')) return;
    const input = container.querySelector<HTMLInputElement>('#wp-asset-url');
    if (!input) return;
    event.preventDefault();
    void run(input, target.closest<HTMLElement>('#wp-asset-url-add'));
  };

  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return;
    const input = (event.target as HTMLElement).closest<HTMLInputElement>('#wp-asset-url');
    if (!input) return;
    event.preventDefault();
    void run(input, container.querySelector<HTMLElement>('#wp-asset-url-add'));
  };

  // 容器是重绘的锚点：`#wp-frag-list` 本身不会被替换，内容会被覆盖
  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeydown);
  return () => {
    container.removeEventListener('click', onClick);
    container.removeEventListener('keydown', onKeydown);
  };
}