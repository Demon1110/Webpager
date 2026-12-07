/**
 * 自建片段的本地存储：只存模板与元信息，节点树里只引用 id。
 * 用 localStorage（片段数量小、同步读取，启动即可用）；不可用时退内存。
 */
export interface CustomFragmentRecord {
  id: string;
  name: string;
  group: string;
  templateHtml: string;
  createdAt: string;
  /** 粘贴时被剥离的脚本 / 按钮数（§5.11 交互失效提示） */
  lostInteraction?: { scripts: number; buttons: number };
}

const KEY = 'webpager.fragments.v1';
let memory: CustomFragmentRecord[] = [];
let fallback = false;

function empty(): CustomFragmentRecord[] {
  return fallback ? memory : [];
}

function read(): CustomFragmentRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return empty();
    return parsed.filter((item): item is CustomFragmentRecord => Boolean(item?.id && item?.templateHtml));
  } catch {
    return empty();
  }
}

function write(list: CustomFragmentRecord[]): void {
  memory = list;
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    fallback = false;
  } catch {
    // 隐私模式/配额不足：保留内存副本，本会话可用
    fallback = true;
  }
}

export function loadCustomFragments(): CustomFragmentRecord[] {
  memory = read();
  return memory;
}

export function saveCustomFragments(list: CustomFragmentRecord[]): void {
  write(list);
}

export function addCustomFragment(record: CustomFragmentRecord): CustomFragmentRecord[] {
  const list = [...read().filter((item) => item.id !== record.id), record];
  write(list);
  return list;
}

export function removeCustomFragment(id: string): CustomFragmentRecord[] {
  const list = read().filter((item) => item.id !== id);
  write(list);
  return list;
}
