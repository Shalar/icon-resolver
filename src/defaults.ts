import { EmojiProvider } from './providers/EmojiProvider.js';
import { FaviconProvider } from './providers/FaviconProvider.js';
import { FontAwesomeProvider } from './providers/FontAwesomeProvider.js';
import { GenerativeProvider } from './providers/GenerativeProvider.js';
import { DashboardIconsProvider, SelfHstProvider, type SlugImageProviderOptions } from './providers/SlugImageProvider.js';
import type { IconProvider } from './types.js';

export interface DefaultProviderOptions {
  readonly dashboardIcons?: SlugImageProviderOptions;
  readonly selfHst?: SlugImageProviderOptions;
  /** Use this instead of the built-in EmojiProvider, e.g. one from `/emoji-shortcodes`. */
  readonly emoji?: EmojiProvider;
  /** Use this instead of a Free-only FontAwesomeProvider, e.g. one from `FontAwesomeProvider.create`. */
  readonly fontAwesome?: FontAwesomeProvider;
}

/**
 * Providers that need no icon data and contact no third party, kept alphabetized.
 * Their prefixes do not overlap, so this order is safe; put custom providers first to override.
 * Add Iconify sets, `custom:`, local files, direct URLs and favicon APIs explicitly.
 */
export function getDefaultProviders(options: DefaultProviderOptions = {}): IconProvider[] {
  return [
    new DashboardIconsProvider(options.dashboardIcons),
    options.emoji ?? new EmojiProvider(),
    new FaviconProvider(),
    options.fontAwesome ?? new FontAwesomeProvider(),
    new GenerativeProvider(),
    new SelfHstProvider(options.selfHst),
  ];
}
