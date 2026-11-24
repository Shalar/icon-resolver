// Measures minified + gzipped browser bundle size per provider, using the built dist/ output.
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';

const cases = {
  'IconResolver (core only)': `import { IconResolver } from './dist/index.js'; globalThis.x = IconResolver;`,
  'getDefaultProviders() + resolver': `import { IconResolver, getDefaultProviders } from './dist/index.js'; globalThis.x = new IconResolver({ providers: getDefaultProviders() });`,
  CustomProvider: `import { CustomProvider } from './dist/index.js'; globalThis.x = CustomProvider;`,
  DashboardIconsProvider: `import { DashboardIconsProvider } from './dist/index.js'; globalThis.x = DashboardIconsProvider;`,
  DirectUrlProvider: `import { DirectUrlProvider } from './dist/index.js'; globalThis.x = DirectUrlProvider;`,
  'EmojiProvider (no shortcodes)': `import { EmojiProvider } from './dist/index.js'; globalThis.x = new EmojiProvider();`,
  '/emoji-shortcodes loader': `import { loadEmojiWithShortcodes } from './dist/sets/emojiShortcodes.js'; globalThis.x = loadEmojiWithShortcodes;`,
  FaviconApiProvider: `import { FaviconApiProvider } from './dist/index.js'; globalThis.x = FaviconApiProvider;`,
  FaviconProvider: `import { FaviconProvider } from './dist/index.js'; globalThis.x = FaviconProvider;`,
  FontAwesomeProvider: `import { FontAwesomeProvider } from './dist/index.js'; globalThis.x = FontAwesomeProvider;`,
  GenerativeProvider: `import { GenerativeProvider } from './dist/index.js'; globalThis.x = GenerativeProvider;`,
  'IconifyProvider (code only)': `import { IconifyProvider } from './dist/index.js'; globalThis.x = IconifyProvider;`,
  '/mdi loader': `import { loadMaterialDesignIcons } from './dist/sets/mdi.js'; globalThis.x = loadMaterialDesignIcons;`,
  '/simple-icons loader': `import { loadSimpleIcons } from './dist/sets/simpleIcons.js'; globalThis.x = loadSimpleIcons;`,
  'RemoteIconSetProvider (mdi-/si- via cache)': `import { RemoteIconSetProvider } from './dist/index.js'; globalThis.x = RemoteIconSetProvider;`,
  LocalImageProvider: `import { LocalImageProvider } from './dist/index.js'; globalThis.x = LocalImageProvider;`,
  SelfHstProvider: `import { SelfHstProvider } from './dist/index.js'; globalThis.x = SelfHstProvider;`,
};

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
console.log('| Bundle | Initial (min / gzip) | Loaded on demand (min / gzip) |\n|---|---:|---:|');
for (const [label, contents] of Object.entries(cases)) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd(), loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    splitting: true,
    outdir: 'measure-out',
    logLevel: 'silent',
  });
  // Bundle the entry plus statically imported chunks as "initial"; dynamic-import-only chunks as "on demand".
  const meta = await build({
    stdin: { contents, resolveDir: process.cwd(), loader: 'js' },
    bundle: true, minify: true, format: 'esm', platform: 'browser', write: false,
    splitting: true, outdir: 'measure-out', metafile: true, logLevel: 'silent',
  });
  const outputs = meta.metafile.outputs;
  const entry = Object.keys(outputs).find((name) => outputs[name].entryPoint !== undefined);
  const initial = new Set([entry]);
  for (const name of initial) {
    for (const imp of outputs[name].imports) if (imp.kind === 'import-statement' && outputs[imp.path]) initial.add(imp.path);
  }
  let initialMin = 0, initialGz = 0, lazyMin = 0, lazyGz = 0;
  for (const file of result.outputFiles) {
    const name = Object.keys(outputs).find((key) => file.path.endsWith(key));
    const size = file.contents.length, gz = gzipSync(file.contents).length;
    if (initial.has(name)) { initialMin += size; initialGz += gz; } else { lazyMin += size; lazyGz += gz; }
  }
  const lazy = lazyMin === 0 ? '-' : `${kb(lazyMin)} / ${kb(lazyGz)}`;
  console.log(`| ${label} | ${kb(initialMin)} / ${kb(initialGz)} | ${lazy} |`);
}
