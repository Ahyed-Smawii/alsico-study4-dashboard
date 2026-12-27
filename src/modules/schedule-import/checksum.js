/**
 * Computes SHA-256 hex digest for an ArrayBuffer / Uint8Array.
 * Works natively in modern browsers and Node.js 18+/24+ via Web Crypto API.
 */
export async function computeSha256Hex(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (globalThis.crypto && globalThis.crypto.subtle) {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('SHA-256 hashing is unavailable in this runtime.');
}

export function shortChecksum(hex, length = 12) {
  if (!hex || typeof hex !== 'string') return '—';
  return hex.slice(0, length);
}
