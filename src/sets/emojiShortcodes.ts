import { EmojiProvider } from '../providers/EmojiProvider.js';
import { missingPackage } from './loadError.js';

/** An EmojiProvider with GitHub-style shortcodes (`:rocket:`) from `emojibase-data` (MIT). */
export async function loadEmojiWithShortcodes(): Promise<EmojiProvider> {
  try {
    const module = await import('emojibase-data/en/shortcodes/github.json', { with: { type: 'json' } });
    return new EmojiProvider({ shortcodes: EmojiProvider.buildShortcodeMap(module.default) });
  } catch (error) {
    throw missingPackage('emojibase-data', error);
  }
}
