import type { ResolvedIcon } from './types.js';

/** Generic picture-frame glyph used when nothing else resolves. Drawn for this package. */
export const BUILTIN_FALLBACK_ICON: ResolvedIcon = Object.freeze({
  kind: 'svg',
  viewBox: '0 0 24 24',
  body:
    '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="3" width="18" height="18" rx="3"/>' +
    '<circle cx="9" cy="9" r="1.5"/>' +
    '<path d="M5 19l5-6 4 4 2-2 3 4"/></g>',
});
