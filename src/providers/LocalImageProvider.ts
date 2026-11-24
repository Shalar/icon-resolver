import { fail } from '../failure.js';
import { normalizeBaseUrl } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

export interface LocalImageProviderOptions {
  /** Where the app serves its icon folder, e.g. `/item-icons` or a mirror URL. */
  readonly baseUrl: string;
  /**
   * Files known to exist, as relative paths (`networking/monit.png`). When given, other names
   * return `unknown-icon`. Pass a Set you refresh, or use `loadLocalImageProvider` from `/server`.
   */
  readonly files?: { has(path: string): boolean };
}

const FILE_FORM = /^[^\s:]+\.(?:svg|png|jpe?g|webp|gif|ico)$/i;
export const LOCAL_ICON_EXTENSIONS: readonly string[] = ['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico'];
export const LOCAL_ICON_SEGMENT: RegExp = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
export const LOCAL_ICON_MAX_DEPTH = 4;

/** Dashy's local icon form: `maltrail.png` or `networking/monit.png`, served from an app folder. */
export class LocalImageProvider implements IconProvider {
  public readonly name: string = 'local-image';
  private readonly baseUrl: string;
  private readonly files: { has(path: string): boolean } | undefined;

  public constructor(options: LocalImageProviderOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl, 'LocalImageProvider baseUrl');
    this.files = options.files;
  }

  public matches(value: string): boolean {
    return FILE_FORM.test(value) && !/^https?:/i.test(value);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const segments = value.split('/');
    const safe = segments.length <= LOCAL_ICON_MAX_DEPTH
      && segments.every((segment) => LOCAL_ICON_SEGMENT.test(segment) && !segment.includes('..'));
    if (!safe) return fail('unsafe', 'Local icon paths may only contain simple file and folder names');
    if (this.files !== undefined && !this.files.has(value)) return fail('unknown-icon', `No local icon "${value}"`);
    return { kind: 'image', src: `${this.baseUrl}/${segments.map(encodeURIComponent).join('/')}` };
  }
}
