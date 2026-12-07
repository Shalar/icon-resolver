import { ConfigurationError } from '../errors.js';
import { fail } from '../failure.js';
import { isSafeAppUrl } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

const PREFIX = 'custom-';

/** Maps an app-owned icon ID to a URL or root-relative path; return null if unknown. */
export type CustomIconLookup = (id: string) => string | null | undefined;

const ID_PATTERN = /^[a-z0-9](?:[a-z0-9_-]|\.(?!\.)){0,99}$/i;

/** `custom-my-logo`, resolved through an app callback (for icons the app stores). Like the other sets, the prefix ends in `-`. */
export class CustomProvider implements IconProvider {
  public readonly name: string = 'custom';
  private readonly lookup: CustomIconLookup;

  public constructor(lookup: CustomIconLookup) {
    if (typeof lookup !== 'function') throw new ConfigurationError('CustomProvider needs a lookup callback');
    this.lookup = lookup;
  }

  public matches(value: string): boolean {
    return value.toLowerCase().startsWith(PREFIX);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const id = value.slice(PREFIX.length);
    if (!ID_PATTERN.test(id)) return fail('unsafe', 'Custom icon IDs may contain letters, digits, ".", "_" and "-"');
    const src = this.lookup(id);
    if (src === null || src === undefined || src === '') return fail('unknown-icon', `No custom icon "${id}"`);
    if (!isSafeAppUrl(src)) return fail('unsafe', 'Custom icon lookup returned an unsafe URL');
    return { kind: 'image', src };
  }
}
