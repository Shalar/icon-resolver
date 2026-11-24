import { fail } from '../failure.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

const MAX_GLYPH_LENGTH = 32;
const GLYPH = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\u200d\ufe0f\u20e3#*0-9])+$/u;
const GLYPH_CORE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const CODE_POINT = /^u\+([0-9a-f]{4,6})$/i;
const SHORTCODE = /^:([a-z0-9_+-]{1,64}):$/i;
const PICTOGRAPHIC = /^\p{Extended_Pictographic}$/u;

export interface EmojiProviderOptions {
  /** Shortcode (without colons) to emoji map. Without it, `:rocket:` returns the fallback. See the `/emoji-shortcodes` entry point. */
  readonly shortcodes?: ReadonlyMap<string, string>;
}

/** Emoji pasted directly (🚀), as a code point (U+1F680), or as a shortcode (:rocket:). */
export class EmojiProvider implements IconProvider {
  public readonly name: string = 'emoji';
  private readonly shortcodes: ReadonlyMap<string, string> | undefined;

  public constructor(options: EmojiProviderOptions = {}) {
    this.shortcodes = options.shortcodes;
  }

  /** Converts an emojibase shortcode dataset (hexcode to shortcode or shortcodes) into a lookup map. */
  public static buildShortcodeMap(data: Readonly<Record<string, string | readonly string[]>>): ReadonlyMap<string, string> {
    const map = new Map<string, string>();
    for (const [hexcode, names] of Object.entries(data)) {
      const codePoints = hexcode.split('-').map((part) => Number.parseInt(part, 16));
      if (codePoints.some((point) => !Number.isInteger(point) || point < 0 || point > 0x10ffff)) continue;
      const glyph = String.fromCodePoint(...codePoints);
      for (const name of typeof names === 'string' ? [names] : names) {
        if (!map.has(name)) map.set(name.toLowerCase(), glyph);
      }
    }
    return map;
  }

  public matches(value: string): boolean {
    return SHORTCODE.test(value) || CODE_POINT.test(value) || EmojiProvider.isGlyph(value);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    if (EmojiProvider.isGlyph(value)) return { kind: 'text', text: value };

    const codePoint = CODE_POINT.exec(value);
    if (codePoint?.[1] !== undefined) {
      const point = Number.parseInt(codePoint[1], 16);
      if (point > 0x10ffff) return fail('unsafe', 'Code point out of range');
      const glyph = String.fromCodePoint(point);
      if (!PICTOGRAPHIC.test(glyph)) return fail('unknown-icon', `${value.toUpperCase()} is not an emoji`);
      return { kind: 'text', text: glyph };
    }

    const shortcode = SHORTCODE.exec(value);
    if (shortcode?.[1] !== undefined) {
      if (this.shortcodes === undefined) return fail('unknown-icon', 'Emoji shortcode data is not loaded');
      const glyph = this.shortcodes.get(shortcode[1].toLowerCase());
      return glyph === undefined ? fail('unknown-icon', `No emoji named "${shortcode[1]}"`) : { kind: 'text', text: glyph };
    }
    return null;
  }

  private static isGlyph(value: string): boolean {
    return value.length <= MAX_GLYPH_LENGTH && GLYPH.test(value) && GLYPH_CORE.test(value);
  }
}
