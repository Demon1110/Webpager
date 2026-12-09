/**
 * 素材内容指纹（去重用）。
 *
 * 素材按**字节**去重：同一张图重复上传、同一个远端文件被两个页面各拖一次，
 * 都应该只留一条记录。判定依据就是这里的摘要，所以它必须对同一份字节稳定。
 *
 * 优先 `crypto.subtle.digest('SHA-256')`（浏览器与 Node 18+ 都有）；
 * 非安全上下文（`http://` 内网页）拿不到 `subtle`，退回 FNV-1a 并加 `fnv1a:` 前缀——
 * 哈希值一眼能看出强度，也不会和真 SHA-256 混淆。
 */

/** 摘要形状：64 位十六进制（SHA-256）或 `fnv1a:` 前缀的 32 位十六进制 */
export type ContentHash = string;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  // 不直接传 view：某些实现的 digest 只接受完整的 ArrayBuffer，且不接受共享内存
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function hexOf(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** 字节 → 内容指纹 */
export async function contentHash(bytes: Uint8Array): Promise<ContentHash> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      return hexOf(new Uint8Array(await subtle.digest('SHA-256', toArrayBuffer(bytes))));
    } catch {
      // 少数环境有 subtle 但拒绝非安全上下文的调用，落到兜底
    }
  }
  return `fnv1a:${fnv1a(bytes)}`;
}

/** 32 位 FNV-1a：兜底用，够区分不同图片，但**不是**密码学摘要 */
export function fnv1a(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}