/**
 * 素材仓库：内容去重、本地持久化回填、远端上传换 URL。
 *
 * 这一层的价值全在「同一张图只存一份」和「刷新后还能拿回字节」，
 * 所以测试不用 jsdom，直接给内存后端与假上传器，断言写入次数与来源字段。
 */
import { describe, expect, it, vi } from 'vitest';
import { AssetRepository } from '../src/editor/assets/assetRepository';
import { memoryBlobStore } from '../src/editor/assets/blobStore';
import { contentHash, fnv1a } from '../src/editor/assets/digest';
import type { RemoteAssetStorage } from '../src/editor/assets/remoteStorage';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const OTHER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);

function blobOf(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: 'image/webp' });
}

describe('内容指纹', () => {
  it('同一份字节得出同一个摘要，不同字节不同摘要', async () => {
    const a = await contentHash(PNG);
    const b = await contentHash(new Uint8Array(PNG));
    const c = await contentHash(OTHER);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    // 有 subtle 时是 64 位十六进制；没有时是 fnv1a 前缀
    expect(a === `${await contentHash(PNG)}`).toBe(true);
    expect(a.length === 64 || a.startsWith('fnv1a:')).toBe(true);
  });

  it('fnv1a 兜底稳定且定长', () => {
    expect(fnv1a(PNG)).toBe(fnv1a(new Uint8Array(PNG)));
    expect(fnv1a(PNG)).toHaveLength(8);
  });
});

describe('AssetRepository', () => {
  it('同一份字节入库两次：第二次命中去重，不重复写后端', async () => {
    const store = memoryBlobStore();
    const save = vi.spyOn(store, 'save');
    const repo = new AssetRepository({ store });
    const first = await repo.ingest({ id: 'a', blob: blobOf(PNG), mime: 'image/webp', fileName: 'a.webp' });
    const second = await repo.ingest({ id: 'b', blob: blobOf(PNG), mime: 'image/webp', fileName: 'b.webp' });

    expect(first.deduped).toBeNull();
    expect(second.deduped).toBe('a');
    expect(save).toHaveBeenCalledTimes(1);
    expect(first.hash).toBe(second.hash);
  });

  it('不同字节各占一条，且能按 id 取回', async () => {
    const repo = new AssetRepository({ store: memoryBlobStore() });
    await repo.ingest({ id: 'a', blob: blobOf(PNG), mime: 'image/webp', fileName: 'a.webp' });
    await repo.ingest({ id: 'b', blob: blobOf(OTHER), mime: 'image/webp', fileName: 'b.webp' });
    expect([...(await repo.load('a'))!]).toEqual([...PNG]);
    expect([...(await repo.load('b'))!]).toEqual([...OTHER]);
  });

  it('hydrate 把后端里的字节装回热缓存（刷新后的场景）', async () => {
    const store = memoryBlobStore();
    const writer = new AssetRepository({ store });
    await writer.ingest({ id: 'a', blob: blobOf(PNG), mime: 'image/webp', fileName: 'a.webp' });

    // 新实例 = 新页面：缓存空，只能靠后端
    const reader = new AssetRepository({ store });
    expect(reader.peek('a')).toBeNull();
    expect(await reader.hydrate(['a'])).toBe(1);
    expect([...(reader.peek('a') ?? [])]).toEqual([...PNG]);
  });

  it('配了远端：上传一次并回落 URL，字节不落本地后端', async () => {
    const store = memoryBlobStore();
    const save = vi.spyOn(store, 'save');
    const remember = vi.spyOn(store, 'rememberHash');
    const remote: RemoteAssetStorage = { upload: vi.fn(async () => ({ url: 'https://cdn.test/a.webp' })) };
    const repo = new AssetRepository({ store, remote });

    const result = await repo.ingest({ id: 'a', blob: blobOf(PNG), mime: 'image/webp', fileName: 'a.webp' });
    expect(result.url).toBe('https://cdn.test/a.webp');
    expect(remote.upload).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    expect(remember).toHaveBeenCalledTimes(1);
    // 会话内仍能拿到字节预览（不用等图床回源）
    expect(repo.peek('a')?.byteLength).toBe(PNG.byteLength);
  });

  it('远端失败：退回本地存储并带回原因，入库不失败', async () => {
    const store = memoryBlobStore();
    const remote: RemoteAssetStorage = {
      upload: async () => {
        throw new Error('HTTP 502');
      }
    };
    const repo = new AssetRepository({ store, remote });
    const result = await repo.ingest({ id: 'a', blob: blobOf(PNG), mime: 'image/webp', fileName: 'a.webp' });
    expect(result.remoteError).toContain('502');
    expect(result.url).toBeNull();
    expect([...(await repo.load('a'))!]).toEqual([...PNG]);
  });

  it('remove：字节与指纹索引一起清，之后同一份字节不再命中去重', async () => {
    const repo = new AssetRepository({ store: memoryBlobStore() });
    await repo.ingest({ id: 'a', blob: blobOf(PNG), mime: 'image/webp', fileName: 'a.webp' });
    await repo.remove('a');
    expect(await repo.load('a')).toBeNull();
    const again = await repo.ingest({ id: 'b', blob: blobOf(PNG), mime: 'image/webp', fileName: 'b.webp' });
    expect(again.deduped).toBeNull();
  });
});