/**
 * 本地存档（§6.6）：IndexedDB 单条记录；写入失败切内存模式，不做周期重试。
 */
import type { Project } from '../model/types';

const DB_NAME = 'webpager';
const STORE = 'projects';
const KEY = 'current';

export type StorageMode = 'idb' | 'memory';

export interface StorageState {
  mode: StorageMode;
  lastSavedAt: string | null;
  error: string | null;
}

export class ProjectStorage {
  state: StorageState = { mode: 'idb', lastSavedAt: null, error: null };
  private memory: Project | null = null;
  private db: IDBDatabase | null = null;
  private pending: number | null = null;

  private async open(): Promise<IDBDatabase | null> {
    if (this.db) return this.db;
    if (typeof indexedDB === 'undefined') return null;
    return new Promise((resolve) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        this.db = request.result;
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
    });
  }

  /** 防抖保存；600ms 内多次编辑只写一次 */
  schedule(project: Project, delay = 600): void {
    this.memory = project;
    if (this.pending !== null) window.clearTimeout(this.pending);
    this.pending = window.setTimeout(() => {
      this.pending = null;
      void this.save(project);
    }, delay);
  }

  async save(project: Project): Promise<void> {
    this.memory = project;
    if (this.state.mode === 'memory') return;
    const db = await this.open();
    if (!db) {
      this.state = { mode: 'memory', lastSavedAt: null, error: 'IndexedDB 不可用' };
      return;
    }
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(project, KEY);
      tx.oncomplete = () => {
        this.state = { mode: 'idb', lastSavedAt: new Date().toISOString(), error: null };
        resolve();
      };
      tx.onerror = () => {
        this.state = { mode: 'memory', lastSavedAt: this.state.lastSavedAt, error: '存档写入失败（配额或隐私模式）' };
        resolve();
      };
    });
  }

  async load(): Promise<Project | null> {
    if (this.state.mode === 'memory') return this.memory;
    const db = await this.open();
    if (!db) return this.memory;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as Project | undefined) ?? this.memory);
      request.onerror = () => resolve(this.memory);
    });
  }
}
