/**
 * Detects SVG content that could run code or load other resources when the file is opened as a
 * document (for example if a cache is served without iconResponseHeaders). Icons never need any
 * of it, so a match means rejecting the file. Nothing is rewritten. Returns a short reason, or null.
 */
export function findSvgActiveContent(bytes: Uint8Array): string | null {
  let text: string;
  try {
    // Invalid UTF-8 could decode differently in a browser than here, so reject it outright.
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return 'not valid UTF-8';
  }
  text = text.replace(/^\ufeff/u, '');

  const declaration = /^\s*<\?xml\b[^>]*\bencoding\s*=\s*["']([^"']*)["']/iu.exec(text);
  if (declaration?.[1] !== undefined && !/^(?:utf-?8|us-ascii)$/iu.test(declaration[1].trim())) {
    return `unsupported encoding "${declaration[1]}"`;
  }
  if (/<\?xml-stylesheet\b/iu.test(text)) return 'xml-stylesheet instruction';
  const entities = checkEntities(text);
  if (entities !== null) return entities;

  // Everything below also runs on the text with character references decoded, so encoded
  // markup (&#60;script&#62;) or &#106;avascript: can't slip through.
  const decoded = decodeReferences(text);
  for (const source of [text, decoded]) {
    // Element names can carry a namespace prefix (<x:script>).
    const element = ACTIVE_ELEMENT.exec(source);
    if (element?.[1] !== undefined) return `<${element[1].toLowerCase()}> element`;
    // Event handler attributes (onload=, onclick=, ...), including after `/` as in <svg/onload=...>.
    const handler = /[\s"'/](?:[a-z_][\w.-]*:)?(on[a-z]+)\s*=/iu.exec(source);
    if (handler?.[1] !== undefined) return `${handler[1].toLowerCase()} attribute`;
  }

  // Animations that rewrite links or handlers (<set attributeName="href" to="javascript:...">).
  if (/\battributename\s*=\s*["']?\s*(?:[a-z_][\w.-]*:)?(?:href|on[a-z]+)\b/iu.test(text)) return 'animated link or handler';

  // Remove whitespace too, so java&#x09;script: can't slip through.
  const compact = decoded.replace(/[\s\u0000-\u001f]+/gu, '').toLowerCase();
  for (const scheme of ['javascript:', 'vbscript:', 'livescript:']) {
    if (compact.includes(scheme)) return `${scheme} URL`;
  }
  const data = /data:(?!image\/(?:png|jpe?g|gif|webp|avif)[;,])[a-z0-9.+/-]*/u.exec(compact);
  if (data !== null) return `${data[0]} URL`;
  if (compact.includes('@import')) return 'CSS @import';
  if (compact.includes('expression(')) return 'CSS expression()';

  // Links may only point inside the file (#id) or at embedded raster data.
  for (const match of decoded.matchAll(/(?:^|[\s"'/])(?:[a-z_][\w.-]*:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/giu)) {
    const target = (match[1] ?? match[2] ?? match[3] ?? '').replace(/[\s\u0000-\u001f]+/gu, '').toLowerCase();
    if (target !== '' && !target.startsWith('#') && !/^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/u.test(target)) {
      return 'external reference';
    }
  }
  for (const match of compact.matchAll(/url\(([^)]*)\)/gu)) {
    const target = (match[1] ?? '').replace(/^["']|["']$/gu, '');
    if (!target.startsWith('#') && !/^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/u.test(target)) {
      return 'external CSS url()';
    }
  }
  return null;
}

const ACTIVE_ELEMENT = /<\s*(?:[a-z_][\w.-]*:)?(script|foreignobject|iframe|embed|object|handler|listener|applet|meta|link|base|frame|frameset)\b/iu;
const MAX_ENTITIES = 20;

/**
 * Allows only simple internal entities whose values are plain text, as Adobe Illustrator emits
 * (<!ENTITY ns_flows "http://ns.adobe.com/Flows/1.0/">). Values without `<`, `&` or `%` can't
 * carry markup or reference other entities, so there's no hidden code and no expansion bomb.
 */
function checkEntities(text: string): string | null {
  const declarations = text.match(/<!ENTITY\b[^>]*>/giu) ?? [];
  if (declarations.length > MAX_ENTITIES) return 'too many entity declarations';
  for (const declaration of declarations) {
    if (!/^<!ENTITY\s+[a-z_][\w.-]*\s+(?:"[^"<&%]*"|'[^'<&%]*')\s*>$/iu.test(declaration)) {
      return 'entity declaration';
    }
  }
  return null;
}

const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n', sol: '/', lpar: '(', rpar: ')' };

function decodeReferences(text: string): string {
  // Repeat so double-encoded input (&amp;#106;) is decoded fully too.
  let current = text;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = current.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/giu, (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
      const point = hex !== undefined ? Number.parseInt(hex, 16) : dec !== undefined ? Number.parseInt(dec, 10) : Number.NaN;
      if (Number.isInteger(point)) return point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
      return name === undefined ? whole : (NAMED[name.toLowerCase()] ?? whole);
    });
    if (next === current) break;
    current = next;
  }
  return current;
}
