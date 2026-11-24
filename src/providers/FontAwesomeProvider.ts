import { ConfigurationError } from '../errors.js';
import { fail } from '../failure.js';
import { isSafeSlug } from '../safety/patterns.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

/** Style classes available in Font Awesome Free. */
const FREE_STYLES: ReadonlySet<string> = new Set(['fas', 'far', 'fab', 'fa-solid', 'fa-regular', 'fa-brands']);

/** Style classes that need a Font Awesome Pro kit. */
const PRO_STYLES: ReadonlySet<string> = new Set([
  'fal', 'fat', 'fad', 'fass', 'fasr', 'fasl', 'fast', 'fasds', 'fak',
  'fa-light', 'fa-thin', 'fa-duotone', 'fa-sharp', 'fa-sharp-duotone', 'fa-kit',
]);

const KIT_CODE_PATTERN = /^[0-9a-f]{10}$/;
const DEFAULT_KIT_BASE_URL = 'https://kit.fontawesome.com';
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_TOKENS = 4;

/** Outcome of checking a Font Awesome licence (a Kit code, as used by Dashy's `fontAwesomeKey`). */
export type FontAwesomeLicenseStatus = 'missing' | 'invalid' | 'unreachable' | 'valid';

/** Minimal fetch signature so tests and server runtimes can inject their own. */
export type LicenseFetch = (url: string, init: { readonly method: 'GET'; readonly signal: AbortSignal }) => Promise<{ readonly status: number }>;

export interface FontAwesomeProviderOptions {
  /** Enable Pro styles. Only set this after a licence has been validated (see `FontAwesomeProvider.create`). */
  readonly pro?: boolean;
  /** Status reported by `licenseStatus`. Defaults to `valid` when `pro` is true, otherwise `missing`. */
  readonly licenseStatus?: FontAwesomeLicenseStatus;
  /** Kit code, exposed through `kitScriptUrl` when Pro is enabled. */
  readonly kitCode?: string;
  readonly kitBaseUrl?: string;
}

export interface FontAwesomeCreateOptions {
  /** Font Awesome Kit code (10 hex characters). Missing or invalid means Free only. */
  readonly license?: string | undefined;
  /** Check the kit against Font Awesome's servers. Defaults to true; false trusts the format alone. */
  readonly verify?: boolean;
  readonly fetch?: LicenseFetch;
  readonly timeoutMs?: number;
  readonly kitBaseUrl?: string;
}

/**
 * Resolves `fa-rocket`, `fas fa-rocket`, `fab fa-monero`, `fa-solid fa-rocket` and similar
 * into Font Awesome class names. The app loads the font itself (Free CSS or the kit script).
 */
export class FontAwesomeProvider implements IconProvider {
  public readonly name: string = 'font-awesome';
  public readonly pro: boolean;
  public readonly licenseStatus: FontAwesomeLicenseStatus;
  private readonly kitCode: string | undefined;
  private readonly kitBaseUrl: string;

  public constructor(options: FontAwesomeProviderOptions = {}) {
    if (options.kitCode !== undefined && !KIT_CODE_PATTERN.test(options.kitCode)) {
      throw new ConfigurationError('kitCode must be a 10-character Font Awesome Kit code');
    }
    this.pro = options.pro === true;
    this.licenseStatus = options.licenseStatus ?? (this.pro ? 'valid' : 'missing');
    this.kitCode = options.kitCode;
    this.kitBaseUrl = (options.kitBaseUrl ?? DEFAULT_KIT_BASE_URL).replace(/\/+$/u, '');
  }

  /**
   * Validates a licence once, at startup, then returns a provider. Never throws for a bad licence:
   * a missing, malformed, rejected or unreachable kit produces a Free-only provider.
   */
  public static async create(options: FontAwesomeCreateOptions = {}): Promise<FontAwesomeProvider> {
    const license = options.license?.trim().toLowerCase() ?? '';
    const kitBaseUrl = options.kitBaseUrl ?? DEFAULT_KIT_BASE_URL;
    if (license === '') return new FontAwesomeProvider({ licenseStatus: 'missing', kitBaseUrl });
    if (!KIT_CODE_PATTERN.test(license)) return new FontAwesomeProvider({ licenseStatus: 'invalid', kitBaseUrl });
    const status = options.verify === false
      ? 'valid'
      : await FontAwesomeProvider.verifyKit(license, kitBaseUrl, options.fetch, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    return status === 'valid'
      ? new FontAwesomeProvider({ pro: true, licenseStatus: status, kitCode: license, kitBaseUrl })
      : new FontAwesomeProvider({ licenseStatus: status, kitBaseUrl });
  }

  /** Script URL the app should load for Pro icons, when a valid kit is configured. */
  public get kitScriptUrl(): string | undefined {
    return this.pro && this.kitCode !== undefined ? `${this.kitBaseUrl}/${this.kitCode}.js` : undefined;
  }

  public matches(value: string): boolean {
    const first = value.toLowerCase().split(/\s+/u)[0] ?? '';
    return first.startsWith('fa-') || FREE_STYLES.has(first) || PRO_STYLES.has(first);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const tokens = value.toLowerCase().split(/\s+/u);
    if (tokens.length > MAX_TOKENS || new Set(tokens).size !== tokens.length) {
      return fail('unsafe', 'Unexpected Font Awesome class list');
    }
    const styles: string[] = [];
    const names: string[] = [];
    for (const token of tokens) {
      if (FREE_STYLES.has(token) || PRO_STYLES.has(token)) {
        styles.push(token);
      } else if (token.startsWith('fa-') && isSafeSlug(token.slice(3))) {
        names.push(token);
      } else {
        return fail('unsafe', `Invalid Font Awesome class "${token}"`);
      }
    }
    if (names.length !== 1) return fail('unsafe', 'Expected exactly one icon name such as fa-rocket');
    const needsPro = styles.some((style) => PRO_STYLES.has(style));
    if (needsPro && !this.pro) {
      return fail('license-required', 'This Font Awesome style needs a valid Pro licence');
    }
    if (styles.length === 0) styles.push('fas');
    return { kind: 'font', className: [...styles, ...names].join(' ') };
  }

  private static async verifyKit(
    kitCode: string,
    kitBaseUrl: string,
    fetchFn: LicenseFetch | undefined,
    timeoutMs: number,
  ): Promise<FontAwesomeLicenseStatus> {
    const doFetch = fetchFn ?? FontAwesomeProvider.globalFetch();
    if (doFetch === undefined) return 'unreachable';
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); }, timeoutMs);
    try {
      const response = await doFetch(`${kitBaseUrl.replace(/\/+$/u, '')}/${kitCode}.js`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (response.status >= 200 && response.status < 300) return 'valid';
      if (response.status === 403 || response.status === 404) return 'invalid';
      return 'unreachable';
    } catch {
      return 'unreachable';
    } finally {
      clearTimeout(timer);
    }
  }

  private static globalFetch(): LicenseFetch | undefined {
    const candidate: unknown = (globalThis as { fetch?: unknown }).fetch;
    if (typeof candidate !== 'function') return undefined;
    return (url, init) => (candidate as typeof fetch)(url, init);
  }
}

/** Reads a licence from an environment-like record, e.g. `process.env` or `import.meta.env`. */
export function readFontAwesomeLicense(
  env: Readonly<Record<string, string | undefined>>,
  variableName = 'FONTAWESOME_LICENSE',
): string | undefined {
  const value = env[variableName]?.trim();
  return value === undefined || value === '' ? undefined : value;
}
