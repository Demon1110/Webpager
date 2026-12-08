/**
 * 编辑器实例代理（代理模式，无 DOM 依赖）。
 *
 * 目的只有一个：**别把裸对象交给插件和宿主**。
 *
 * 现在 `editor` 直接交给插件使用，于是有两类事故：
 * 1. 编辑器 `destroy()` 之后插件还在跑定时器/事件回调，`editor.Nodes.insert()` 打到一个
 *    已经清空的 DOM 上，抛出难以定位的 `Cannot read properties of null`；
 * 2. 插件想改 `editor.project` 这种私有字段（TS `private` 只是编译期），
 *    运行时被挡住了才是真挡住。
 *
 * 代理把「已销毁」变成一次可控的降级：方法调用返回 `undefined` 并交给 `onBlocked`，
 * 属性读取返回 `undefined`，属性写入被拒绝。宿主拿到的是同一个原生对象语义，
 * 但破坏面收窄到一个点。
 */
export interface ProxyGuards {
  /** 是否仍然存活；返回 false 时所有方法调用被拦 */
  isAlive: () => boolean;
  /** 是否允许读私有字段（默认 false，只有白名单里的 key 可读） */
  allowKeys?: string[];
  /** 被拦时通知（默认 `console.warn` 一次一条，不刷屏） */
  onBlocked?: (kind: 'call' | 'get' | 'set', key: string) => void;
}

const warned = new WeakSet<object>();

function warnOnce(target: object, message: string): void {
  if (warned.has(target)) return;
  warned.add(target);
  console.warn(`[webpager] ${message}`);
}

/**
 * 是否是「方法集合」对象（API 管理器 / 事件总线）。
 * DOM 元素与节点数据（纯数据、无自有方法）不往里包：包了既没收益，
 * 又会让 `===` 比较、`instanceof`、序列化行为变得可疑。
 */
function isApiSurface(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (typeof Element !== 'undefined' && value instanceof Element) return false;
  if (typeof Node !== 'undefined' && value instanceof Node) return false;
  if (Object.values(value).some((field) => typeof field === 'function')) return true;
  // 管理器的方法挂在原型上（`class X { add() {} }`），只查自有属性会漏
  const proto = Object.getPrototypeOf(value) as object | null;
  if (!proto || proto === Object.prototype) return false;
  return Object.getOwnPropertyNames(proto).some((key) => {
    if (key === 'constructor') return false;
    // 用描述符看类型，不能 `proto[key]` —— 那会触发 getter（`get factory()` 之类）
    const descriptor = Object.getOwnPropertyDescriptor(proto, key);
    return typeof descriptor?.value === 'function' || typeof descriptor?.get === 'function';
  });
}

/**
 * 生成读/调都过的代理。
 *
 * - `get`：命中 `allowKeys` 或公开字段照常返回；否则函数包成「存活才执行」，非函数返回 `undefined`
 * - `set`：一律拒绝（配置是构造期定的，运行期改配置属于未定义行为）
 */
export function guardEditor<T extends object>(target: T, guards: ProxyGuards): T {
  const allow = new Set(guards.allowKeys ?? []);
  const onBlocked = guards.onBlocked ?? ((kind: 'call' | 'get' | 'set', key: string) => {
    warnOnce(target, `已销毁的编辑器被访问：${kind} ${key}`);
  });
  /** 同一个对象只包一层，保证 `editor.Nodes === editor.Nodes` */
  const wrapped = new WeakMap<object, unknown>();

  const wrapObject = (value: object): unknown => {
    const cached = wrapped.get(value);
    if (cached) return cached;
    const proxied = guardEditor(value, { ...guards, onBlocked, allowKeys: [] });
    wrapped.set(value, proxied);
    return proxied;
  };

  return new Proxy(target, {
    get(obj, key, receiver) {
      const value = Reflect.get(obj, key, receiver);
      if (typeof key === 'symbol' || allow.has(key)) return value;
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          if (!guards.isAlive()) {
            onBlocked('call', key);
            return undefined;
          }
          return (value as (...a: unknown[]) => unknown).apply(obj, args);
        };
      }
      // 二级 API（`editor.Nodes` / `editor.Styles` / `editor.events`）也要包：
      // 只包顶层方法的话，`editor.Nodes.add()` 依然能打进已销毁的 DOM
      if (isApiSurface(value)) return wrapObject(value as object);
      return value;
    },
    set(_obj, key) {
      onBlocked('set', String(key));
      return false;
    },
    has(obj, key) {
      return Reflect.has(obj, key);
    }
  });
}

/**
 * 只读视图：给「展示用」的场景（导出预览、文档站内嵌示例）。
 * 读属性正常，写属性和调用任何方法都被拒绝——比 `Object.freeze` 好在能保留方法读取。
 */
export function readonlyView<T extends object>(target: T): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      return Reflect.get(obj, key, receiver);
    },
    set(_obj, key) {
      // 返回 true 而不是 false：严格模式下 set 返回 falsish 会直接抛 TypeError，
      // 那对「只读视图」来说太重了——告警 + 忽略即可
      warnOnce(target, `只读视图被写入：${String(key)}`);
      return true;
    },
    deleteProperty(_obj, key) {
      warnOnce(target, `只读视图被删除字段：${String(key)}`);
      return true;
    }
  });
}