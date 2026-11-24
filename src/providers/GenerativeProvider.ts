import { fail } from '../failure.js';
import { fnv1a, SeededRandom } from '../hash.js';
import { UrlGuard } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

const GRID = 5;

/**
 * `generative`: a deterministic, symmetric 5x5 identicon generated locally. Seeded by
 * `context.seed`, else the host of `context.url` (so each service gets its own icon).
 */
export class GenerativeProvider implements IconProvider {
  public readonly name: string = 'generative';

  public matches(value: string): boolean {
    return value.toLowerCase() === 'generative';
  }

  public resolve(_value: string, context: IconContext): ProviderResult {
    const seed = GenerativeProvider.seedFrom(context);
    if (seed === null) return fail('missing-context', 'generative needs an item URL or seed');
    return { kind: 'svg', viewBox: `0 0 ${String(GRID)} ${String(GRID)}`, body: GenerativeProvider.render(seed) };
  }

  /** Builds the SVG body. Output contains only generated numbers, never input text. */
  public static render(seed: string): string {
    const random = new SeededRandom(fnv1a(seed));
    const hue = random.next() % 360;
    const saturation = 45 + (random.next() % 30);
    const lightness = 40 + (random.next() % 20);
    const half = Math.ceil(GRID / 2);
    const cells: string[] = [];
    for (let row = 0; row < GRID; row += 1) {
      for (let column = 0; column < half; column += 1) {
        if ((random.next() & 1) === 0) continue;
        cells.push(`M${String(column)} ${String(row)}h1v1h-1z`);
        const mirror = GRID - 1 - column;
        if (mirror !== column) cells.push(`M${String(mirror)} ${String(row)}h1v1h-1z`);
      }
    }
    if (cells.length === 0) cells.push(`M2 2h1v1h-1z`);
    return `<path fill="hsl(${String(hue)} ${String(saturation)}% ${String(lightness)}%)" d="${cells.join('')}"/>`;
  }

  private static seedFrom(context: IconContext): string | null {
    const explicit = context.seed?.trim();
    if (explicit !== undefined && explicit !== '') return explicit;
    const rawUrl = context.url?.trim();
    if (rawUrl === undefined || rawUrl === '') return null;
    return UrlGuard.parseHttpUrl(rawUrl)?.host ?? rawUrl;
  }
}
