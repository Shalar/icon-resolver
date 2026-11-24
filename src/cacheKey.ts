import { sha256Hex } from './sha256.js';

const NAMESPACE = /^[a-z0-9-]{1,32}$/;
const KEY_PATTERN = /^[a-z0-9-]{1,32}\/[a-z0-9_-][a-z0-9._-]{0,199}$/;
const MAX_ID_LENGTH = 200;

/** Cache keys are `<namespace>/<id>`: lowercase, URL- and filename-safe, no `..`. */
export function isValidCacheKey(key: string): boolean {
  return KEY_PATTERN.test(key) && !key.includes('..');
}

/**
 * Builds a collision-free cache key. The id is lowercased (icon names and hostnames are
 * case-insensitive), then escaped reversibly: `[a-z0-9-]` and single dots stay as they are,
 * and every other character, including `_`, becomes `_xx` (two hex digits) or `_uxxxxxx`.
 * Ids longer than 200 characters become `_h` + SHA-256, a prefix escaping can never produce.
 */
export function cacheKey(namespace: string, id: string): string {
  if (!NAMESPACE.test(namespace)) throw new Error(`Invalid cache key namespace "${namespace}"`);
  const escaped = escapeId(id.toLowerCase());
  return `${namespace}/${escaped.length <= MAX_ID_LENGTH ? escaped : `_h${sha256Hex(id.toLowerCase())}`}`;
}

/** SHA-256 hex digest, for keys derived from arbitrary URLs. */
export function hashKey(value: string): string {
  return sha256Hex(value);
}

function escapeId(id: string): string {
  let out = '';
  let previous = '';
  for (const char of id) {
    const keep = /^[a-z0-9-]$/u.test(char) || (char === '.' && previous !== '.' && out !== '');
    if (keep) {
      out += char;
    } else {
      const point = char.codePointAt(0) ?? 0;
      out += point < 0x100 ? `_${point.toString(16).padStart(2, '0')}` : `_u${point.toString(16).padStart(6, '0')}`;
    }
    previous = char;
  }
  return out === '' ? '_' : out;
}
