/** Lowercase kebab-case slug, as used by icon sets: `home-assistant`, `adguard-home`. */
export const SLUG_PATTERN: RegExp = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Upper bound on any slug or name segment. */
export const MAX_SLUG_LENGTH = 100;

export function isSafeSlug(value: string): boolean {
  return value.length > 0 && value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}

/** Strip a known prefix, case-insensitively. Returns null if the prefix is absent. */
export function stripPrefix(value: string, prefix: string): string | null {
  return value.toLowerCase().startsWith(prefix) ? value.slice(prefix.length) : null;
}
