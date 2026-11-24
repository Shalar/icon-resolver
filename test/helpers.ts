import { loadEmojiWithShortcodes } from '../src/sets/emojiShortcodes.js';
import { loadMaterialDesignIcons } from '../src/sets/mdi.js';
import { loadSimpleIcons } from '../src/sets/simpleIcons.js';
import type { IconProvider } from '../src/types.js';

let cached: Promise<readonly IconProvider[]> | undefined;

/** Loads the data-backed providers once per test file. */
export function loadDataProviders(): Promise<readonly IconProvider[]> {
  cached ??= Promise.all([loadMaterialDesignIcons(), loadSimpleIcons(), loadEmojiWithShortcodes()]);
  return cached;
}
