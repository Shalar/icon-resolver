/**
 * Recognizes Dashy-style icon strings whether or not a provider for them is enabled,
 * so explanations can distinguish "provider disabled" from "not an icon string".
 */
const KNOWN_FORMS: readonly RegExp[] = [
  /^https?:\/\//i,
  /^(?:[\w-]+\/)*[\w.-]+\.(?:svg|png|jpe?g|webp|gif|ico)$/i,
  /(?:^|\s)fa[a-z]*(?:\s|-)/i,
  /^(?:mdi|si|hl|sh)-/i,
  /^favicon(?:-[a-z]+)?$/i,
  /^generative$/i,
  /^custom-/i,
  /^:[\w+-]+:$/,
  /^U\+[0-9a-f]{4,6}$/i,
  /\p{Extended_Pictographic}/u,
];

export function looksLikeKnownForm(value: string): boolean {
  return KNOWN_FORMS.some((pattern) => pattern.test(value));
}
