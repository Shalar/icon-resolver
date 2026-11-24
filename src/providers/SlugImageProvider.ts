import { ConfigurationError } from '../errors.js';
import { cacheKey } from '../cacheKey.js';
import { fail } from '../failure.js';
import { isSafeSlug, stripPrefix } from '../safety/patterns.js';
import { normalizeBaseUrl } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

export type ImageFormat = 'svg' | 'png' | 'webp';

const FORMATS: ReadonlySet<string> = new Set(['svg', 'png', 'webp']);

export interface SlugImageProviderOptions {
  /** Base URL of the icon repository or a local mirror. Files live at `<baseUrl>/<format>/<slug>.<format>`. */
  readonly baseUrl?: string;
  /** Preferred file format. Defaults to `svg`. */
  readonly format?: ImageFormat;
  /** Format offered as `fallbackSrc` for icons not published in the preferred one; `null` disables it. Defaults to `png`. */
  readonly fallbackFormat?: ImageFormat | null;
}

interface SlugImageDefinition {
  readonly name: string;
  readonly prefix: string;
  readonly defaultBaseUrl: string;
  /** Cache key namespace, e.g. `hl`. */
  readonly keyPrefix: string;
}

/** Shared logic for icon repositories laid out as `<base>/<format>/<slug>.<format>`. */
export class SlugImageProvider implements IconProvider {
  public readonly name: string;
  private readonly prefix: string;
  private readonly keyPrefix: string;
  private readonly baseUrl: string;
  private readonly format: ImageFormat;
  private readonly fallbackFormat: ImageFormat | null;

  protected constructor(definition: SlugImageDefinition, options: SlugImageProviderOptions) {
    this.name = definition.name;
    this.prefix = definition.prefix;
    this.keyPrefix = definition.keyPrefix;
    this.baseUrl = normalizeBaseUrl(options.baseUrl ?? definition.defaultBaseUrl, `${definition.name} baseUrl`);
    this.format = SlugImageProvider.checkFormat(options.format ?? 'svg', 'format');
    const fallback = options.fallbackFormat === undefined ? 'png' : options.fallbackFormat;
    this.fallbackFormat = fallback === null ? null : SlugImageProvider.checkFormat(fallback, 'fallbackFormat');
  }

  public matches(value: string): boolean {
    return value.toLowerCase().startsWith(this.prefix);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const slug = stripPrefix(value, this.prefix)?.toLowerCase() ?? '';
    if (!isSafeSlug(slug)) return fail('unsafe', 'Icon names may only contain a-z, 0-9 and single dashes');
    const src = this.urlFor(slug, this.format);
    const key = cacheKey(this.keyPrefix, slug);
    if (this.fallbackFormat === null || this.fallbackFormat === this.format) {
      return { kind: 'image', src, remote: { key, sources: [src] } };
    }
    const fallbackSrc = this.urlFor(slug, this.fallbackFormat);
    return { kind: 'image', src, fallbackSrc, remote: { key, sources: [src, fallbackSrc] } };
  }

  private urlFor(slug: string, format: ImageFormat): string {
    return `${this.baseUrl}/${format}/${slug}.${format}`;
  }

  private static checkFormat(format: string, option: string): ImageFormat {
    if (!FORMATS.has(format)) throw new ConfigurationError(`${option} must be svg, png or webp`);
    return format as ImageFormat;
  }
}

/** `hl-adguard-home` from homarr-labs/dashboard-icons (Apache-2.0). */
export class DashboardIconsProvider extends SlugImageProvider {
  public static readonly defaultBaseUrl = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';

  public constructor(options: SlugImageProviderOptions = {}) {
    super({ name: 'dashboard-icons', prefix: 'hl-', keyPrefix: 'hl', defaultBaseUrl: DashboardIconsProvider.defaultBaseUrl }, options);
  }
}

/** `sh-home-assistant` from selfhst/icons (CC BY 4.0: attribution required). */
export class SelfHstProvider extends SlugImageProvider {
  public static readonly defaultBaseUrl = 'https://cdn.jsdelivr.net/gh/selfhst/icons';

  public constructor(options: SlugImageProviderOptions = {}) {
    super({ name: 'selfhst-icons', prefix: 'sh-', keyPrefix: 'sh', defaultBaseUrl: SelfHstProvider.defaultBaseUrl }, options);
  }
}
