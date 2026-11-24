import type { IconifyJSON } from '@iconify/types';
import { getIconData, iconToSVG } from '@iconify/utils';
import { ConfigurationError } from '../errors.js';
import { fail } from '../failure.js';
import { isSafeSlug, stripPrefix } from '../safety/patterns.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

export interface IconifyProviderOptions {
  /** Provider name, e.g. `mdi`. */
  readonly name: string;
  /** Icon string prefix including the dash, e.g. `mdi-`. */
  readonly prefix: string;
  /** Icon set data from an `@iconify-json/*` package. */
  readonly iconSet: IconifyJSON;
}

/**
 * Resolves `<prefix><name>` to inline SVG from a local Iconify icon set. No network use:
 * the set is passed in before the resolver is built (see the `/mdi` and `/simple-icons` entry points).
 */
export class IconifyProvider implements IconProvider {
  public readonly name: string;
  private readonly prefix: string;
  private readonly iconSet: IconifyJSON;

  public constructor(options: IconifyProviderOptions) {
    if (!/^[a-z][a-z0-9]*-$/.test(options.prefix)) {
      throw new ConfigurationError(`Iconify prefix must look like "mdi-", got "${options.prefix}"`);
    }
    if (typeof options.iconSet !== 'object' || typeof options.iconSet.icons !== 'object') {
      throw new ConfigurationError(`Iconify icon set for "${options.name}" is missing its icons`);
    }
    this.name = options.name;
    this.prefix = options.prefix;
    this.iconSet = options.iconSet;
  }

  public matches(value: string): boolean {
    return value.toLowerCase().startsWith(this.prefix);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const slug = stripPrefix(value, this.prefix)?.toLowerCase() ?? '';
    if (!isSafeSlug(slug)) return fail('unsafe', 'Icon names may only contain a-z, 0-9 and single dashes');
    const data = getIconData(this.iconSet, slug);
    if (data === null) return fail('unknown-icon', `No icon "${slug}" in ${this.name}`);
    const svg = iconToSVG(data);
    return { kind: 'svg', body: svg.body, viewBox: svg.attributes.viewBox };
  }
}
